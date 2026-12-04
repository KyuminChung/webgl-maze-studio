'use strict';
const MazeRules = (() => {
  const DEFAULT_WALL = Object.freeze({height:1.4, color:'#597568'});
  const ROUTE_COLOR = '#ff9e26';
  // Grid coordinates just outside the editable area form a one-block-thick rim.
  function wallAt(maze, x, z) {
    if (x < -1 || z < -1 || x > maze.width || z > maze.height) return null;
    if (x === -1 || z === -1 || x === maze.width || z === maze.height) return DEFAULT_WALL;
    return maze.walls[z * maze.width + x];
  }
  function shortestPath(maze, from, to) {
    const {width, height, walls} = maze;
    const count = width * height;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 ||
        from >= count || to >= count || walls[from] || walls[to]) return [];
    const parent = new Int32Array(count).fill(-1);
    const queue = new Int32Array(count);
    let head = 0, tail = 0;
    parent[from] = from;
    queue[tail++] = from;
    function visit(next, previous) {
      if (parent[next] !== -1 || walls[next]) return;
      parent[next] = previous;
      queue[tail++] = next;
    }
    while (head < tail && parent[to] === -1) {
      const cell = queue[head++];
      const column = cell % width;
      if (column > 0) visit(cell - 1, cell);
      if (column < width - 1) visit(cell + 1, cell);
      if (cell >= width) visit(cell - width, cell);
      if (cell < count - width) visit(cell + width, cell);
    }
    if (parent[to] === -1) return [];
    const path = [to];
    while (path[path.length - 1] !== from) path.push(parent[path[path.length - 1]]);
    return path.reverse();
  }

  function inRange(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }
  function create(width, height) {
    if (!inRange(width,10,40) || !inRange(height,10,40)) throw Error('가로와 세로는 10~40 사이의 정수로 입력해 주세요.');
    return {width, height, start:null, exit:null, walls:Array(width * height).fill(null), blocks:[]};
  }
  function footprint(maze, block) {
    if (!inRange(block.x,0,maze.width-1) || !inRange(block.z,0,maze.height-1) ||
        !inRange(block.w,1,maze.width-block.x) || !inRange(block.d,1,maze.height-block.z))
      throw Error('벽이 격자를 벗어납니다. 위치나 크기를 조정해 주세요.');
    if (!Number.isFinite(block.height) || block.height < 0.5 || block.height > 3 || !/^#[a-f0-9]{6}$/i.test(block.color))
      throw Error('높이는 0.5~3 사이로, 색상은 유효한 값으로 지정해 주세요.');
    const cells = [];
    for (let z = block.z; z < block.z + block.d; z++)
      for (let x = block.x; x < block.x + block.w; x++) cells.push(z * maze.width + x);
    return cells;
  }
  function remove(maze,block) {
    const cells = footprint(maze,block);
    for (const cell of cells) maze.walls[cell] = null;
    maze.blocks.splice(maze.blocks.indexOf(block),1);
    return cells;
  }
  function place(maze,block,previous=null) {
    const cells = footprint(maze,block);
    if (cells.some(cell => cell === maze.start || cell === maze.exit))
      throw Error('시작점과 출구는 벽으로 덮을 수 없어요.');
    if (cells.some(cell => maze.walls[cell] && maze.walls[cell] !== previous))
      throw Error('다른 벽과 겹칩니다. 위치나 크기를 조정해 주세요.');
    if (previous) remove(maze,previous);
    maze.blocks.push(block);
    for (const cell of cells) maze.walls[cell] = block;
  }
  function encode(maze) {
    const {width,height,start,exit,blocks} = maze;
    return JSON.stringify({version:1,width,height,start,exit,blocks});
  }
  function decode(json) {
    const data = JSON.parse(json);
    if (data.version !== 1) throw Error('지원하지 않는 저장 형식입니다.');
    const maze = create(data.width, data.height);
    if (![data.start,data.exit].every(i => inRange(i,0,maze.walls.length-1)) || data.start === data.exit ||
        !Array.isArray(data.blocks) || data.blocks.length > maze.walls.length) throw Error('저장된 미로의 형식이 올바르지 않습니다.');
    maze.start = data.start;
    maze.exit = data.exit;
    for (const b of data.blocks) place(maze,b);
    if (!shortestPath(maze,maze.start,maze.exit).length) throw Error('저장된 미로의 경로가 막혀 있습니다.');
    return maze;
  }
  return {DEFAULT_WALL,ROUTE_COLOR,wallAt,create,place,remove,shortestPath,encode,decode};
})();

