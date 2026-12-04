/* Walking, collision and the explored area of the map share the editor's cell coordinates. */
(() => {
  'use strict';

  const SPEED = 2.8; // Cells per second
  const PLAYER_RADIUS = 0.24; // Clears the arms and feet throughout the walking cycle.
  const HINT_SECONDS = 180;
  const MAX_PITCH = 80 * Math.PI / 180;
  const ACTIONS = {
    KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    KeyQ: 'turnLeft', KeyE: 'turnRight',
    forward: 'forward', back: 'back', left: 'left', right: 'right',
    turnLeft: 'turnLeft', turnRight: 'turnRight'
  };

  class MazeGame {
    constructor({ canvas, minimap, maze, lightAngle, brightness, onTick, onWin, onError }) {
      Object.assign(this, { canvas, minimap, maze, lightAngle, brightness, onTick, onWin, onError });
      this.keys = new Set();
      this.running = false;
      this.frame = now => this.updateFrame(now);
    }

    start() {
      this.stop();
      const { start, width, height } = this.maze;
      const col = start % width;
      const row = Math.floor(start / width);
      this.player = { x: col + 0.5, z: row + 0.5, yaw: this.initialYaw(col, row), pitch: -0.09, walk: 0 };
      this.walkPhase = 0;
      this.visibleCells = new Uint8Array(width * height);
      this.explored = 0;
      this.currentCell = -1;
      this.path = [];
      this.hint = false;
      this.lastSecond = -1;
      this.activeMs = 0;
      this.activeSince = document.hidden ? null : performance.now();
      this.previousFrame = null;
      this.drag = null;
      this.minimap.setAttribute('role', 'img');
      this.minimap.setAttribute('aria-label', '주변을 탐색하면 드러나는 미니맵');

      try {
        this.mapContext = this.minimap.getContext('2d');
        if (!this.mapContext) throw new Error('미니맵을 그릴 수 없습니다.');
        this.renderer = createMazeRenderer(this.canvas);
        this.running = true;
        this.bindInputs();
        this.refreshMap(this.maze.start);
        this.updateFrame(performance.now());
        return this.running;
      } catch (error) {
        this.fail(error);
        return false;
      }
    }

    stop() {
      this.running = false;
      if (this.frameId != null) cancelAnimationFrame(this.frameId);
      this.frameId = null;
      this.events?.abort();
      this.events = null;
      this.clearInputs();
      this.renderer?.dispose();
      this.renderer = null;
    }

    fail(error) {
      this.stop();
      this.onError?.(error);
    }

    setLighting(angle, brightness) {
      this.lightAngle = angle;
      this.brightness = brightness;
    }

    setMove(key, pressed) {
      if (!this.running || !Object.hasOwn(ACTIONS, key)) return;
      if (pressed) this.keys.add(key);
      else this.keys.delete(key);
    }

    clearInputs() {
      this.keys.clear();
      if (this.drag && this.canvas.hasPointerCapture(this.drag.id)) {
        this.canvas.releasePointerCapture(this.drag.id);
      }
      this.drag = null;
    }

    bindInputs() {
      this.events = new AbortController();
      const options = { signal: this.events.signal };
      const { canvas } = this;
      window.addEventListener('keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(ACTIONS, event.code)) return;
        if (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
        event.preventDefault();
        this.setMove(event.code, true);
      }, options);
      window.addEventListener('keyup', event => this.setMove(event.code, false), options);
      window.addEventListener('blur', () => this.clearInputs(), options);
      document.addEventListener('visibilitychange', () => {
        const now = performance.now();
        if (document.hidden) {
          if (this.activeSince !== null) this.activeMs += now - this.activeSince;
          this.activeSince = null;
          this.clearInputs();
          cancelAnimationFrame(this.frameId);
          this.frameId = null;
        } else if (this.activeSince === null) {
          this.activeSince = now;
          this.previousFrame = null;
          this.frameId = requestAnimationFrame(this.frame);
        }
      }, options);

      canvas.addEventListener('pointerdown', event => {
        if (this.drag || event.button !== 0) return;
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
        canvas.focus({ preventScroll: true });
        event.preventDefault();
      }, options);
      canvas.addEventListener('pointermove', event => {
        if (this.drag?.id !== event.pointerId) return;
        this.player.yaw += (event.clientX - this.drag.x) * 0.008;
        const pitch = this.player.pitch - (event.clientY - this.drag.y) * 0.006;
        this.player.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
        this.drag.x = event.clientX;
        this.drag.y = event.clientY;
      }, options);
      const endDrag = event => {
        if (this.drag?.id === event.pointerId) this.drag = null;
      };
      for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(eventName, endDrag, options);
      }
      canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        this.fail(new Error('3D 화면 연결이 끊겼습니다. 다시 플레이해 주세요.'));
      }, options);
    }

    initialYaw(col, row) {
      const { width, height, walls } = this.maze;
      for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const x = col + dx, z = row + dz;
        if (x >= 0 && z >= 0 && x < width && z < height && !walls[z * width + x]) {
          return Math.atan2(dx, -dz);
        }
      }
      return 0;
    }

    canStand(x, z) {
      const { width, height, walls } = this.maze;
      const r = PLAYER_RADIUS;
      if (x < r || z < r || x > width - r || z > height - r) return false;
      for (let row = Math.max(0, Math.floor(z - r)); row <= Math.min(height - 1, Math.floor(z + r)); row++) {
        for (let col = Math.max(0, Math.floor(x - r)); col <= Math.min(width - 1, Math.floor(x + r)); col++) {
          if (!walls[row * width + col]) continue;
          // Closest point of the wall footprint to the player's collision circle.
          const dx = Math.max(col - x, 0, x - col - 1);
          const dz = Math.max(row - z, 0, z - row - 1);
          if (dx * dx + dz * dz < r * r) return false;
        }
      }
      return true;
    }

    move(seconds) {
      const player = this.player;
      if (!this.keys.size) { player.walk = 0; return; }
      const actions = new Set(Array.from(this.keys, key => ACTIONS[key]));
      const turn = Number(actions.has('turnRight')) - Number(actions.has('turnLeft'));
      player.yaw += turn * 2.4 * seconds;
      const side = Number(actions.has('right')) - Number(actions.has('left'));
      const forward = Number(actions.has('forward')) - Number(actions.has('back'));
      const length = Math.hypot(side, forward);
      if (!length) { player.walk = 0; return; }
      const cos = Math.cos(player.yaw), sin = Math.sin(player.yaw);
      const distance = seconds * SPEED / length;
      const dx = (sin * forward + cos * side) * distance;
      const dz = (-cos * forward + sin * side) * distance;
      const startX = player.x, startZ = player.z;
      // The movement timestep is capped so each axis test advances less than the radius.
      if (this.canStand(player.x + dx, player.z)) player.x += dx;
      if (this.canStand(player.x, player.z + dz)) player.z += dz;
      const moved = Math.hypot(player.x - startX, player.z - startZ);
      this.walkPhase = (this.walkPhase + moved * 9) % (2 * Math.PI);
      player.walk = moved ? this.walkPhase : 0;
    }

    refreshMap(cell) {
      const { width, height } = this.maze;
      const x = cell % width, z = Math.floor(cell / width);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx * dx + dz * dz > 4) continue;
          const col = x + dx, row = z + dz;
          if (col < 0 || row < 0 || col >= width || row >= height) continue;
          const i = row * width + col;
          if (!this.visibleCells[i]) { this.visibleCells[i] = 1; this.explored++; }
        }
      }
      this.currentCell = cell;
    }

    drawMinimap() {
      const map = this.minimap, ctx = this.mapContext;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(map.clientWidth * ratio), h = Math.round(map.clientHeight * ratio);
      if (!w || !h) return;
      if (map.width !== w || map.height !== h) { map.width = w; map.height = h; }
      const { width, height, start, exit, walls } = this.maze;
      const cellSize = Math.min(w / width, h / height);
      const x0 = (w - width * cellSize) / 2, z0 = (h - height * cellSize) / 2;
      ctx.fillStyle = '#192923'; ctx.fillRect(0, 0, w, h);
      const gap = cellSize >= 6 ? ratio * 0.55 : 0;
      const tile = (cell, inset = 0) => {
        const x = x0 + (cell % width) * cellSize;
        const z = z0 + Math.floor(cell / width) * cellSize;
        const side = cellSize - gap - 2 * inset;
        ctx.fillRect(x + inset, z + inset, side, side);
      };
      for (let i = 0; i < this.visibleCells.length; i++) {
        if (!this.visibleCells[i]) continue;
        ctx.fillStyle = walls[i] ? '#5b746b' : '#d1dcd1';
        tile(i);
      }
      if (this.hint) {
        ctx.fillStyle = MazeRules.ROUTE_COLOR;
        for (const cell of this.path) tile(cell);
      }
      const markerInset = this.hint ? cellSize * 0.17 : 0;
      if (this.visibleCells[start]) {
        ctx.fillStyle = '#75bb9a';
        tile(start, markerInset);
      }
      if (this.visibleCells[exit] || this.hint) {
        ctx.fillStyle = '#3edbd7';
        tile(exit, markerInset);
      }
      const size = Math.max(3.5 * ratio, Math.min(cellSize * 0.58, 7 * ratio));
      ctx.save();
      ctx.translate(x0 + this.player.x * cellSize, z0 + this.player.z * cellSize);
      ctx.rotate(this.player.yaw);
      ctx.beginPath();
      ctx.moveTo(0, -size); ctx.lineTo(size * 0.7, size * 0.7);
      ctx.lineTo(0, size * 0.4); ctx.lineTo(-size * 0.7, size * 0.7); ctx.closePath();
      ctx.fillStyle = this.hint ? '#fffdf5' : '#ffcd65'; ctx.fill();
      ctx.strokeStyle = '#253c30'; ctx.lineWidth = ratio; ctx.stroke(); ctx.restore();
    }

    updateFrame(now) {
      if (!this.running || this.activeSince === null) return;
      try {
        const dt = this.previousFrame === null ? 0 : Math.min(0.05, Math.max(0, (now - this.previousFrame) / 1000));
        this.previousFrame = now;
        this.move(dt);
        const cell = Math.floor(this.player.z) * this.maze.width + Math.floor(this.player.x);
        const changedCell = this.currentCell !== cell;
        if (changedCell) this.refreshMap(cell);
        const seconds = Math.floor((this.activeMs + Math.max(0, now - this.activeSince)) / 1000);
        if (seconds >= HINT_SECONDS && (!this.hint || changedCell)) {
          this.path = MazeRules.shortestPath(this.maze, cell, this.maze.exit);
          if (!this.hint) this.minimap.setAttribute('aria-label', '탐색한 지형과 현재 위치에서 출구까지의 최단 경로');
          this.hint = true;
        }
        if (seconds !== this.lastSecond || changedCell) {
          this.onTick?.({ seconds, hint: this.hint, explored: this.explored });
          this.lastSecond = seconds;
        }
        this.renderer.draw({ maze: this.maze, player: this.player, path: this.path,
          lightAngle: this.lightAngle, brightness: this.brightness });
        this.drawMinimap();
        if (cell === this.maze.exit) {
          this.stop();
          this.onWin?.(seconds);
        } else {
          this.frameId = requestAnimationFrame(this.frame);
        }
      } catch (error) { this.fail(error); }
    }
  }

  window.MazeGame = MazeGame;
})();
