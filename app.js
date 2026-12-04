'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const storageKey = 'maze-studio.blueprint.v1';
  let maze, phase = 'size', tool = 'paint', selected = null, game = null;
  let focusCell = 0, path = [], hasProject = false, resizing = false;
  const phaseIndex = {size:0, start:1, exit:1, walls:2, ready:3};

  function example() {
    const m = MazeRules.create(16,16);
    m.start = 17; m.exit = 238;
    const pieces = [[3,0,1,4],[3,4,4,1],[6,1,1,3],[8,2,5,1],[11,3,1,3],[13,4,3,1],
      [0,7,5,1],[1,10,1,4],[3,9,1,3],[4,11,3,1],[5,6,1,3],[6,8,4,1],[8,5,1,3],
      [10,7,4,1],[13,8,1,3],[9,10,3,1],[9,11,1,3],[11,13,4,1],[5,13,2,1],[5,14,1,2]];
    for (const [x,z,w,d] of pieces) MazeRules.place(m,{x,z,w,d,...MazeRules.DEFAULT_WALL});
    return m;
  }
  function notice(message='',error=false) {
    $('notice').hidden = !message;
    $('notice').textContent = message;
    $('notice').classList.toggle('error',error);
  }
  function axes(id, count, direction) {
    const axis = $(id); axis.replaceChildren();
    for (let n=1;n<=count;n++) {
      if (n !== 1 && n !== count && (n % 5 || count-n<2)) continue;
      const tick = document.createElement('span');
      tick.textContent = n;
      tick.style[direction] = ((n-.5)/count*100)+'%';
      axis.append(tick);
    }
  }
  function buildGrid() {
    const grid = $('grid'), plot = grid.parentElement;
    plot.style.setProperty('--columns',maze.width);
    plot.style.setProperty('--rows',maze.height);
    plot.style.aspectRatio = maze.width+' / '+maze.height;
    grid.style.gridTemplateColumns = 'repeat('+maze.width+', 1fr)';
    grid.style.gridTemplateRows = 'repeat('+maze.height+', 1fr)';
    const fragment = document.createDocumentFragment();
    for (let i=0;i<maze.walls.length;i++) {
      const cell = document.createElement('button');
      cell.type = 'button'; cell.className = 'cell'; cell.dataset.index = i;
      fragment.append(cell);
    }
    grid.replaceChildren(fragment);
    axes('xAxis',maze.width,'left'); axes('yAxis',maze.height,'top');
    focusCell = Math.min(focusCell,maze.walls.length-1);
  }
  function drawGrid(changed) {
    const locked = phase === 'size' || phase === 'ready';
    const grid = $('grid');
    grid.classList.toggle('paintable', phase === 'walls' && tool === 'paint');
    function drawCell(i) {
      const cell = grid.children[i];
      const start = i === maze.start, exit = i === maze.exit, wall = maze.walls[i];
      const classes = 'cell'+(start?' is-start':exit?' is-exit':wall?' is-wall':'')+(wall && wall===selected?' selected':'');
      if (cell.className !== classes) cell.className = classes;
      const marker = start?'S':exit?'E':'';
      if (cell.textContent !== marker) cell.textContent = marker;
      if (wall) cell.style.setProperty('--wall-color',wall.color);
      else cell.style.removeProperty('--wall-color');
      cell.disabled = locked; cell.tabIndex = !locked && i===focusCell ? 0 : -1;
      cell.setAttribute('aria-label', (i%maze.width+1)+'열 '+(Math.floor(i/maze.width)+1)+'행 '+(start?'시작점':exit?'출구':wall?'벽':'빈칸'));
    }
    if (changed) changed.forEach(drawCell);
    else for (let i=0; i<maze.walls.length; i++) drawCell(i);
  }
  function render(changed) {
    path = hasProject ? MazeRules.shortestPath(maze, maze.start, maze.exit) : [];
    drawGrid(changed);
    document.querySelectorAll('.steps li').forEach((li,i) => {
      li.className = i===phaseIndex[phase]?'current':i<phaseIndex[phase]?'done':'';
      if (i===phaseIndex[phase]) li.setAttribute('aria-current','step'); else li.removeAttribute('aria-current');
    });
    $('sizePanel').hidden = phase!=='size';
    $('pointsPanel').hidden = phase!=='start' && phase!=='exit';
    $('wallsPanel').hidden = phase!=='walls'; $('readyPanel').hidden = phase!=='ready';
    $('newMaze').hidden = !hasProject;
    $('newMaze').textContent = resizing?'현재 설계로 돌아가기':'공간 크기 다시 정하기';
    $('pointTitle').textContent = phase==='start'?'시작점 지정':'출구 지정';
    $('pointPrompt').textContent = phase==='start'?'평면도에서 출발할 빈칸을 선택하세요.':'시작점과 다른 빈칸을 눌러 출구를 지정하세요.';
    $('paintTool').classList.toggle('active',tool==='paint'); $('selectTool').classList.toggle('active',tool==='select');
    $('paintTool').setAttribute('aria-pressed',tool==='paint'); $('selectTool').setAttribute('aria-pressed',tool==='select');
    $('blockForm').hidden = !selected || tool!=='select';
    $('toolHint').textContent = tool==='paint'?'빈칸에서 드래그하면 벽을 그리고, 벽에서 드래그하면 지워요. 한 칸만 바꾸려면 클릭하세요.':'평면도에서 바꾸고 싶은 벽을 선택하세요.';
    $('routeStatus').classList.toggle('blocked', !path.length);
    const routeMessage = path.length?'✓　시작점과 출구가 연결되어 있어요.':'경로가 막혔어요. 벽을 옮기거나 지워서 출구까지 길을 열어 주세요.';
    if ($('routeStatus').textContent !== routeMessage) $('routeStatus').textContent = routeMessage;
    $('confirmMaze').disabled = !path.length;
    $('dim').textContent = (!hasProject?'배치 예시 · ':'')+maze.width+' × '+maze.height;
    $('statSize').textContent = hasProject?maze.width+' × '+maze.height:'—';
    $('statWalls').textContent = hasProject?maze.blocks.length+'개':'—';
    $('statDist').textContent = path.length?(path.length-1)+'칸':'—';
  }
  function switchPhase(next) { endStroke(); phase=next; selected=null; notice(); render(); }
  function selectWall(block) {
    selected=block;
    if (!block) { notice('수정할 벽을 선택하세요.'); return; }
    for (const [id,value] of Object.entries({blockX:block.x+1,blockZ:block.z+1,blockW:block.w,blockD:block.d,blockH:block.height,blockColor:block.color})) $(id).value=value;
  }
  function clickCell(cell) {
    focusCell=cell; notice();
    const wall=maze.walls[cell];
    if (phase==='start' || phase==='exit') {
      if (wall || (phase==='exit' && maze.start===cell)) { notice('벽이나 시작점과 겹치지 않는 빈칸을 선택하세요.',true); return; }
      if (phase==='start') { maze.start=cell; switchPhase('exit'); }
      else { maze.exit=cell; tool='paint'; switchPhase('walls'); }
      return;
    }
    if (phase!=='walls') return;
    if (tool==='select') selectWall(wall);
    else if (cell===maze.start || cell===maze.exit) notice('시작점과 출구는 벽으로 덮을 수 없어요.',true);
    else paintWall(cell, Boolean(wall), new Set());
    render();
  }
  function paintWall(index, erase, changed) {
    if (index === maze.start || index === maze.exit) return;
    const wall = maze.walls[index];
    if (erase && wall) {
      for (const cell of MazeRules.remove(maze,wall)) changed.add(cell);
    } else if (!erase && !wall) {
      MazeRules.place(maze,{x:index%maze.width,z:Math.floor(index/maze.width),w:1,d:1,...MazeRules.DEFAULT_WALL});
      changed.add(index);
    }
  }
  const grid = $('grid');
  let stroke = null;
  function endStroke() {
    if (!stroke) return;
    const id = stroke.id;
    stroke = null;
    if (grid.hasPointerCapture(id)) grid.releasePointerCapture(id);
  }
  grid.addEventListener('pointerdown',e=>{
    const cell = e.target.closest('[data-index]');
    if (phase !== 'walls' || tool !== 'paint' || !cell || stroke || !e.isPrimary || e.button !== 0) return;
    const index = Number(cell.dataset.index);
    if (index === maze.start || index === maze.exit) {
      notice('시작점과 출구는 그대로 두고, 다른 칸에서 벽을 그려 주세요.'); return;
    }
    e.preventDefault();
    const changed = new Set([focusCell, index]);
    focusCell = index; cell.focus({preventScroll:true}); notice();
    stroke = {id:e.pointerId, erase:Boolean(maze.walls[index]), x:e.clientX, y:e.clientY};
    grid.setPointerCapture(e.pointerId);
    paintWall(index,stroke.erase,changed);
    render(changed);
  });

  // Traverse cell boundaries between pointer samples, including fast diagonal strokes.
  function traceCells(x0,y0,x1,y1,visit) {
    let x=Math.floor(x0), y=Math.floor(y0);
    const endX=Math.floor(x1), endY=Math.floor(y1);
    const dx=x1-x0, dy=y1-y0, sx=Math.sign(dx), sy=Math.sign(dy);
    visit(y*maze.width+x);
    while (x!==endX || y!==endY) {
      const tx=x===endX ? Infinity : (x+(sx>0?1:0)-x0)/dx;
      const ty=y===endY ? Infinity : (y+(sy>0?1:0)-y0)/dy;
      if (tx<=ty) x+=sx;
      if (ty<=tx) y+=sy;
      visit(y*maze.width+x);
    }
  }
  function extendStroke(e) {
    if (!stroke || stroke.id !== e.pointerId) return;
    const rect = grid.getBoundingClientRect();
    const area = grid.closest('.board-area');
    const viewport = area.getBoundingClientRect();
    const viewLeft = viewport.left + area.clientLeft, viewTop = viewport.top + area.clientTop;
    const left=rect.left+grid.clientLeft, top=rect.top+grid.clientTop;
    const cellW=(rect.width-2*grid.clientLeft)/maze.width, cellH=(rect.height-2*grid.clientTop)/maze.height;
    const changed = new Set();
    function sample(point) {
      const x=point.clientX, y=point.clientY;
      const px=stroke.x, py=stroke.y;
      stroke.x=x; stroke.y=y;
      if (x===px && y===py) return;
      // Clip the segment to the visible grid so a captured pointer outside cannot paint hidden cells.
      let enter=0, leave=1;
      function clip(start,delta,min,max) {
        if (min>max) return false;
        if (!delta) return start>=min && start<=max;
        const a=(min-start)/delta, b=(max-start)/delta;
        enter=Math.max(enter,Math.min(a,b)); leave=Math.min(leave,Math.max(a,b));
        return enter<=leave;
      }
      const dx=x-px, dy=y-py;
      if (!clip(px,dx,Math.max(left,viewLeft),Math.min(left+cellW*maze.width,viewLeft+area.clientWidth)-0.001) ||
          !clip(py,dy,Math.max(top,viewTop),Math.min(top+cellH*maze.height,viewTop+area.clientHeight)-0.001)) return;
      const col = t=>Math.max(0,Math.min(maze.width-0.00001,(px+dx*t-left)/cellW));
      const row = t=>Math.max(0,Math.min(maze.height-0.00001,(py+dy*t-top)/cellH));
      traceCells(col(enter),row(enter),col(leave),row(leave), i=>paintWall(i,stroke.erase,changed));
    }
    for (const point of e.getCoalescedEvents?.() || []) sample(point);
    sample(e);
    if (changed.size) render(changed);
  }
  grid.addEventListener('pointermove',extendStroke);
  grid.addEventListener('pointerup',e=>{
    if (stroke?.id===e.pointerId) { extendStroke(e); endStroke(); }
  });
  for (const name of ['lostpointercapture','pointercancel']) {
    grid.addEventListener(name,e=>{ if (stroke?.id===e.pointerId) endStroke(); });
  }
  window.addEventListener('blur',endStroke);
  grid.addEventListener('click',e=>{
    // A pointer stroke already handles its first cell; keyboard/AT clicks use the button action.
    if (phase==='walls' && tool==='paint' && e.detail>0) return;
    const cell=e.target.closest('[data-index]'); if (cell) clickCell(Number(cell.dataset.index));
  });
  $('grid').addEventListener('keydown',e=>{
    const i=Number(e.target.dataset.index), x=i%maze.width, z=Math.floor(i/maze.width);
    const moves={ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
    if (!moves[e.key]) return;
    e.preventDefault();
    const [dx,dz]=moves[e.key], nx=x+dx, nz=z+dz;
    if (nx<0||nx>=maze.width||nz<0||nz>=maze.height) return;
    focusCell=nz*maze.width+nx; e.target.tabIndex=-1;
    const next=$('grid').children[focusCell]; next.tabIndex=0; next.focus();
  });
  $('sizeForm').onsubmit = event => {
    event.preventDefault();
    try {
      const fresh=MazeRules.create($('width').valueAsNumber,$('height').valueAsNumber);
      if (hasProject && !window.confirm('현재 배치를 지우고 새 격자를 만들까요?')) return;
      maze=fresh; hasProject=true; resizing=false; focusCell=0; buildGrid(); switchPhase('start');
    } catch (err) { notice(err.message,true); }
  };
  let previousPhase;
  $('newMaze').onclick = ()=>{
    if (resizing) { resizing=false; switchPhase(previousPhase); return; }
    previousPhase=phase; resizing=true; $('width').value=maze.width; $('height').value=maze.height; switchPhase('size');
  };
  $('paintTool').onclick = ()=>{tool='paint'; selected=null; notice(); render();};
  $('selectTool').onclick = ()=>{endStroke(); tool='select'; notice(); render();};
  $('changeBlock').onclick = ()=>{
    if (!selected) return;
    const b={x:$('blockX').valueAsNumber-1,z:$('blockZ').valueAsNumber-1,w:$('blockW').valueAsNumber,d:$('blockD').valueAsNumber,height:$('blockH').valueAsNumber,color:$('blockColor').value};
    try { MazeRules.place(maze,b,selected); selected=b; notice('변경한 벽을 적용했어요.'); render(); }
    catch(err) { notice(err.message,true); }
  };
  $('changePoints').onclick = ()=>{ maze.start=null; maze.exit=null; switchPhase('start'); };
  $('confirmMaze').onclick = ()=>{ if (path.length) switchPhase('ready'); };
  $('resumeEdit').onclick = ()=>switchPhase('walls');
  function updateLoadButton() {
    try { $('loadMaze').disabled=!localStorage.getItem(storageKey); }
    catch { $('loadMaze').disabled=true; }
  }
  $('saveMaze').onclick = ()=>{
    try { localStorage.setItem(storageKey,MazeRules.encode(maze)); updateLoadButton(); notice('현재 미로를 이 브라우저에 저장했어요.'); }
    catch { notice('브라우저 저장 공간에 쓸 수 없어요. 저장 설정을 확인하세요.',true); }
  };
  $('loadMaze').onclick = ()=>{
    try {
      const restored=MazeRules.decode(localStorage.getItem(storageKey));
      if (hasProject && MazeRules.encode(maze)!==MazeRules.encode(restored) && !window.confirm('저장한 미로로 현재 설계를 교체할까요?')) return;
      maze=restored; hasProject=true; resizing=false; focusCell=0; buildGrid(); switchPhase('ready'); notice('저장한 미로를 열었어요.');
    } catch { notice('저장된 미로를 열 수 없어요.'); }
  };
  const time = sec=>String(Math.floor(sec/60)).padStart(2,'0')+':'+String(Math.floor(sec%60)).padStart(2,'0');
  function showScreen(screen) {
    endStroke();
    game?.stop();
    game=null;
    for (const id of ['home','editor','play']) $(id).hidden=id!==screen;
    $('loadMaze').hidden=screen!=='editor';
    $('winPanel').hidden=true;
    $('homeNotice').hidden=true;
    window.scrollTo(0,0);
  }
  function openHome() {
    showScreen('home');
    $('quickPlay').focus({preventScroll:true});
  }
  function openEditor() {
    showScreen('editor');
    if (!maze) {
      maze=example();
      buildGrid();
      render();
    }
    updateLoadButton();
    $('editor').querySelector('h1').focus({preventScroll:true});
  }
  function play(level,origin) {
    showScreen('play');
    const fromEditor=origin==='editor';
    const backLabel=fromEditor?'편집으로':'메인 화면으로';
    for (const id of ['backEdit','winEdit']) {
      $(id).textContent=backLabel;
      $(id).onclick=fromEditor ? ()=>{ openEditor(); switchPhase('walls'); } : openHome;
    }
    $('replay').onclick=()=>play(level,origin);
    const hintOff='3분이 지나면 출구까지의 최단 경로가 바닥과 미니맵에 표시됩니다.';
    $('hintState').textContent=hintOff; $('timer').textContent='00:00';
    game = new MazeGame({canvas:$('scene'),minimap:$('minimap'),maze:level,lightAngle:+$('lightAngle').value,brightness:+$('brightness').value/100,
      onTick({seconds,hint}){ $('timer').textContent=time(seconds); $('hintState').textContent=hint?'주황색 타일을 따라가세요. 미니맵에서도 포탈까지의 길을 볼 수 있어요.':hintOff; },
      onWin(seconds){ $('timer').textContent=time(seconds); $('winTime').textContent='탐색 시간 '+time(seconds); $('winPanel').hidden=false; $('replay').focus(); },
      onError(error){
        const message=error.message || 'WebGL 화면을 열 수 없어요.';
        if (fromEditor) { openEditor(); notice(message,true); }
        else { openHome(); $('homeNotice').textContent=message; $('homeNotice').hidden=false; }
      }
    });
    if (game.start()) $('scene').focus({preventScroll:true});
  }
  $('homeButton').onclick=openHome;
  $('quickPlay').onclick=()=>play(example(),'home');
  $('designMaze').onclick=openEditor;
  $('playMaze').onclick=()=>play(maze,'editor');
  for (const id of ['lightAngle','brightness']) $(id).oninput=()=>game?.setLighting(+$('lightAngle').value,+$('brightness').value/100);
  for (const btn of document.querySelectorAll('[data-move]')) {
    btn.onpointerdown=e=>{e.preventDefault();btn.setPointerCapture(e.pointerId);game?.setMove(btn.dataset.move,true);};
    btn.onlostpointercapture=btn.onpointerup=btn.onpointercancel=()=>game?.setMove(btn.dataset.move,false);
  }
})();

