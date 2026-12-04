// A cell is one world unit. The ground is the XZ plane and +Y points up.
function createMazeRenderer(canvas) {
  'use strict';
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, stencil: true });
  if (!gl) throw new Error('이 브라우저에서 WebGL을 사용할 수 없습니다.');
  const vertexSource = `
    attribute vec3 aPosition, aNormal, aColor;
    uniform mat4 uViewProjection, uModel;
    uniform mediump vec3 uLight;
    uniform bool uShadow;
    varying mediump vec3 vPosition, vNormal, vColor;
    void main() {
      vec3 p = (uModel * vec4(aPosition, 1.0)).xyz;
      vNormal = mat3(uModel) * aNormal;
      if (uShadow) {
        p.xz -= uLight.xz * p.y / uLight.y;
        p.y = 0.009;
      }
      vPosition = p;
      vColor = aColor;
      gl_Position = uViewProjection * vec4(p, 1.0);
    }`;
  const fragmentSource = `
    precision mediump float;
    varying vec3 vPosition, vNormal, vColor;
    uniform vec3 uLight, uEye;
    uniform vec2 uBounds;
    uniform float uBrightness;
    uniform bool uShadow, uFloor, uMasonry;
    uniform bool uPortal;
    uniform float uPhase;
    void main() {
      if (uPortal) {
        vec2 uv = vColor.xy;
        float radius = length(uv);
        if (radius > 1.0) discard;
        float angle = atan(uv.y, uv.x + 0.00001);
        float ripple = 0.01 * sin(angle * 3.0 + uPhase) + 0.008 * sin(angle * 5.0 - uPhase);
        float rim = abs(radius - 0.78 - ripple);
        float glow = exp(-18.0 * rim);
        float edge = 1.0 - smoothstep(0.009, 0.032, rim);
        float wave = cos(17.0 * radius - 2.0 * angle - uPhase + 1.3 * sin(3.0 * angle + 6.0 * radius + uPhase));
        float current = smoothstep(0.40, 1.0, wave) * smoothstep(0.04, 0.56, radius);
        vec3 lake = mix(vec3(0.022, 0.09, 0.17), vec3(0.0, 0.48, 0.50), radius * radius + current * 0.4);
        vec3 color = mix(lake, vec3(0.17, 0.95, 0.86), glow);
        color = mix(color, vec3(0.85, 1.0, 0.95), edge);
        float arc = (1.0 - smoothstep(0.008, 0.022, abs(radius - 0.91)))
                  * smoothstep(0.20, 0.62, cos(3.0 * angle - uPhase));
        color = mix(color, vec3(0.44, 1.0, 0.94), arc);
        float opacity = max(max(1.0 - smoothstep(0.77, 0.86, radius), glow * 0.62), arc);
        gl_FragColor = vec4(color, opacity * (1.0 - smoothstep(0.94, 1.0, radius)));
        return;
      }
      if (uShadow) {
        if (vPosition.x < 0.0 || vPosition.z < 0.0 ||
            vPosition.x > uBounds.x || vPosition.z > uBounds.y) discard;
        gl_FragColor = vec4(0.085, 0.16, 0.145, 0.32 * min(1.0, uBrightness));
        return;
      }
      vec3 base = vColor;
      if (uFloor && vPosition.y > -0.01) {
        vec2 edge = min(fract(vPosition.xz), 1.0-fract(vPosition.xz));
        float joint = 1.0 - smoothstep(0.003, 0.018, min(edge.x, edge.y));
        base *= 1.0 - joint * 0.19;
        base *= 0.985 + 0.015 * mod(floor(vPosition.x) + floor(vPosition.z), 2.0);
      }
      if (uMasonry && abs(vNormal.y) < 0.5) {
        float along = abs(vNormal.x) > 0.5 ? vPosition.z : vPosition.x;
        float row = vPosition.y * 2.0;
        vec2 course = fract(vec2(along + 0.5 * mod(floor(row), 2.0), row));
        vec2 seam = min(course, 1.0 - course);
        float mortar = 1.0 - smoothstep(0.001, 0.013, min(seam.x, seam.y * 0.5));
        base *= 1.0 - mortar * 0.16;
      }
      float diffuse = max(dot(normalize(vNormal), uLight), 0.0);
      float sky = 0.09 * max(vNormal.y, 0.0);
      vec3 rgb = base * (0.45 + sky + uBrightness * (0.10 + 0.59 * diffuse));
      float fog = smoothstep(8.0, 28.0, distance(uEye, vPosition)) * 0.75;
      gl_FragColor = vec4(mix(rgb, vec3(0.79,0.84,0.80), fog), 1.0);
    }`;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(message);
  }
  gl.useProgram(program);
  const loc = {};
  for (const name of ['uModel','uViewProjection','uLight','uEye','uBrightness','uShadow','uFloor','uMasonry','uBounds','uPortal','uPhase']) {
    loc[name] = gl.getUniformLocation(program, name);
  }
  const attributes = ['aPosition','aNormal','aColor'].map(name => gl.getAttribLocation(program,name));
  attributes.forEach(attribute => gl.enableVertexAttribArray(attribute));
  const buffers = [];
  function makeBuffer() {
    const mesh = { buffer: gl.createBuffer(), count: 0 };
    buffers.push(mesh.buffer);
    return mesh;
  }
  const floorMesh = makeBuffer(), wallMesh = makeBuffer(), markerMesh = makeBuffer();
  const portalMesh = makeBuffer();
  const pathMesh = makeBuffer(), avatarMesh = makeBuffer();
  const identity = flatten(mat4());

  function rgb(hex) {
    const n = parseInt(hex.replace('#',''), 16);
    return [((n >> 16) & 255)/255, ((n >> 8) & 255)/255, (n & 255)/255];
  }
  const palette = {
    floor: rgb('#dfd3b6'), outside: rgb('#bbc8b8'),
    start: rgb('#378c77'), exit: rgb('#46c9b9'),
    route: rgb(MazeRules.ROUTE_COLOR),
    skin: rgb('#f8f8f8')
  };
  function quad(data, a,b,c,d, normal, color) {
    for (const point of [a,b,c,a,c,d]) data.push(...point, ...normal, ...color);
  }
  function plane(data,x0,z0,x1,z1,y,color) {
    quad(data,[x0,y,z0],[x0,y,z1],[x1,y,z1],[x1,y,z0],[0,1,0],color);
  }
  // Walls sit on the floor, so the underside need not be sent to the GPU.
  function box(data,x0,y0,z0,x1,y1,z1,color,top=color, sides=null) {
    plane(data,x0,z0,x1,z1,y1,top);
    if (!sides || sides[0]) quad(data,[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],[0,0,-1],color);
    if (!sides || sides[1]) quad(data,[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[x0,y0,z1],[0,0,1],color);
    if (!sides || sides[2]) quad(data,[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],[x0,y0,z0],[-1,0,0],color);
    if (!sides || sides[3]) quad(data,[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1],[1,0,0],color);
  }
  function upload(mesh,data,dynamic=false) {
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    mesh.count = data.length / 9;
  }
  function renderMesh(mesh) {
    if (!mesh.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
    attributes.forEach((attr,i) => gl.vertexAttribPointer(attr,3,gl.FLOAT,false,36,12*i));
    gl.drawArrays(gl.TRIANGLES,0,mesh.count);
  }
  // The portal buffer uses its color attribute for signed disk coordinates.
  const disk = [];
  for (const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
    disk.push(u * 0.49, v * 0.49, 0, 0, 0, 1, u, v, 0);
  }
  upload(portalMesh, disk);

  function floorHalo(data, x, z) {
    // Leave the center open so the amber route is visible under the portal.
    const rings = [[0.39, 0.42], [0.33, 0.345]];
    for (const [inner, outer] of rings) {
      for (let n=0; n<48; n++) {
        const a=n*Math.PI/24, b=(n+1)*Math.PI/24;
        const point=(r,t)=>[x+r*Math.cos(t),0.017,z+r*Math.sin(t)];
        quad(data,point(inner,a),point(inner,b),point(outer,b),point(outer,a),[0,1,0],palette.exit);
      }
    }
  }
  function renderPortal(maze, eye) {
    const x=maze.exit%maze.width+0.5, z=Math.floor(maze.exit/maze.width)+0.5;
    const phase=(performance.now()%8000)*Math.PI/4000;
    const y=0.70+0.035*Math.sin(phase);
    const dx=eye[0]-x, dz=eye[2]-z;
    const yaw=Math.atan2(dx,dz)*180/Math.PI;
    const tilt=-Math.atan2(eye[1]-y,Math.hypot(dx,dz))*180/Math.PI;
    const billboard=mult(translate(x,y,z),mult(rotateY(yaw),rotateX(tilt)));
    gl.uniformMatrix4fv(loc.uModel,false,flatten(billboard));
    gl.uniform1i(loc.uPortal,1);
    gl.uniform1f(loc.uPhase,phase);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    renderMesh(portalMesh);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.uniform1i(loc.uPortal,0);
  }
  function rebuild(maze) {
    const {width:w, height:h} = maze;
    const floor = [], wallData = [], markers = [];
    plane(floor,-90,-90,w+90,h+90,-0.065,palette.outside);
    plane(floor,0,0,w,h,0,palette.floor);
    upload(floorMesh,floor);
    const heightAt = (x,z) => MazeRules.wallAt(maze,x,z)?.height ?? 0;
    // Include the exterior ring in the same mesh so shared faces are culled
    // both between perimeter blocks and where an editor wall touches them.
    for (let z=-1; z<=h; z++) {
      for (let x=-1; x<=w; x++) {
        const wall = MazeRules.wallAt(maze,x,z);
        if (!wall) continue;
        const top=wall.height, color=rgb(wall.color);
        const cap=color.map(v => v * .74 + .17);
        const sides=[heightAt(x,z-1),heightAt(x,z+1),heightAt(x-1,z),heightAt(x+1,z)].map(y => y < top);
        box(wallData,x,0,z,x+1,top,z+1,color,cap,sides);
      }
    }
    upload(wallMesh,wallData);
    const sx=maze.start%w+.5, sz=Math.floor(maze.start/w)+.5;
    const ex=maze.exit%w+.5, ez=Math.floor(maze.exit/w)+.5;
    // A hollow start mark leaves the painted floor underneath visible.
    plane(markers,sx-.38,sz-.38,sx+.38,sz-.31,.012,palette.start);
    plane(markers,sx-.38,sz+.31,sx+.38,sz+.38,.012,palette.start);
    plane(markers,sx-.38,sz-.31,sx-.31,sz+.31,.012,palette.start);
    plane(markers,sx+.31,sz-.31,sx+.38,sz+.31,.012,palette.start);
    floorHalo(markers,ex,ez);
    upload(markerMesh,markers);
  }
  function rebuildPath(path,width) {
    const data=[];
    const inset = 0.018;
    for (const cell of path) {
      const x=cell%width, z=Math.floor(cell/width);
      plane(data,x+inset,z+inset,x+1-inset,z+1-inset,.003,palette.route);
    }
    upload(pathMesh,data,true);
  }
  // Join successive cross sections into a smooth skin, with one normal per vertex.
  function stitchRings(data, rings) {
    for (let i=1; i<rings.length; i++) {
      const a=rings[i-1], b=rings[i];
      for (let j=0; j<a.length; j++) {
        const k=(j+1)%a.length;
        for (const v of [a[j],a[k],b[j],a[k],b[k],b[j]]) {
          data.push(...v, ...palette.skin);
        }
      }
    }
  }
  // Transport the radial axis along a limb to keep its elbows and knees smooth.
  function skinTube(data, centers, sides) {
    let radial=vec3(1,0,0);
    const rings=centers.map(([x,y,z,r], i) => {
      const a=centers[Math.max(0,i-1)], b=centers[Math.min(centers.length-1,i+1)];
      const tangent=normalize(vec3(b[0]-a[0], b[1]-a[1], b[2]-a[2]));
      let lateral=cross(tangent,radial);
      if (length(lateral)<.01) lateral=cross(tangent,vec3(0,1,0));
      lateral=normalize(lateral);
      radial=normalize(cross(lateral,tangent));
      return Array.from({length:sides}, (_,j) => {
        const angle=2*Math.PI*j/sides, c=Math.cos(angle), s=Math.sin(angle);
        const nx=c*radial[0]+s*lateral[0], ny=c*radial[1]+s*lateral[1], nz=c*radial[2]+s*lateral[2];
        return [x+r*nx,y+r*ny,z+r*nz,nx,ny,nz];
      });
    });
    stitchRings(data,rings);
  }
  function mannequinBody() {
    const data=[];
    // Horizontal cross sections form a single surface from hips to neck to blank oval head.
    // Each row contains height, forward/back offset, half width and half depth.
    const profile=[
      [.309,.005,.002,.002],[.320,.007,.058,.044],[.341,.009,.091,.069],
      [.370,.009,.104,.075],[.402,.007,.103,.076],[.445,.003,.095,.067],
      [.493,-.002,.098,.069],[.538,-.006,.111,.078],[.584,-.009,.122,.082],
      [.612,-.009,.119,.075],[.633,-.010,.095,.063],[.650,-.011,.056,.046],
      [.663,-.013,.043,.041],[.675,-.019,.045,.047],[.690,-.024,.063,.063],
      [.714,-.027,.082,.077],[.749,-.024,.094,.087],[.787,-.020,.099,.091],
      [.819,-.017,.095,.089],[.846,-.015,.083,.080],[.869,-.015,.061,.059],
      [.882,-.015,.035,.034],[.887,-.015,.001,.001]
    ];
    const rings=profile.map(([y,z,rx,rz],i) => {
      const a=profile[Math.max(0,i-1)], b=profile[Math.min(profile.length-1,i+1)];
      const dy=b[0]-a[0];
      return Array.from({length:24}, (_,j) => {
        const angle=2*Math.PI*j/24, c=Math.cos(angle), s=Math.sin(angle);
        const nx=rz*c, nz=-rx*s;
        const ny=-(nx*(b[2]-a[2])*c+nz*((b[1]-a[1])-(b[3]-a[3])*s))/dy;
        const normal=normalize(vec3(nx,ny,nz));
        return [rx*c,y,z-rz*s,...normal];
      });
    });
    stitchRings(data,rings);
    return data;
  }
  const bodyMeshData=mannequinBody();
  function avatar(walk) {
    const data=bodyMeshData.slice();
    for (const side of [-1,1]) {
      const step=side*Math.sin(walk);
      const lift=Math.max(0,step)*.038;
      // Advance the foot while the arm on the same side swings back.
      skinTube(data,[
        [side*.050,.372,.007,.049],[side*.061,.329,.008-step*.019,.056],
        [side*.063,.273,.007-step*.040,.051],[side*.068,.199,-.006-step*.065,.039],
        [side*.070,.166,.006-step*.072,.036],[side*.071,.126,.014-step*.084,.038],
        [side*.073,.063+lift,.017-step*.102,.026],[side*.073,.038+lift,.010-step*.106,.028],
        [side*.074,.027+lift,-.017-step*.106,.027],[side*.075,.022+lift,-.049-step*.106,.019],
        [side*.075,.023+lift,-.063-step*.106,.002]
      ],12);
      skinTube(data,[
        [side*.085,.593,-.006,.033],[side*.111,.589,-.005,.044],
        [side*.130,.556,-.003+step*.021,.040],[side*.139,.509,.004+step*.034,.035],
        [side*.147,.453,.011+step*.052,.028],[side*.153,.425,.001+step*.062,.027],
        [side*.158,.390,-.012+step*.070,.028],[side*.161,.356,-.022+step*.084,.021],
        [side*.162,.335,-.024+step*.090,.022],[side*.164,.314,-.025+step*.094,.020],
        [side*.164,.301,-.025+step*.094,.003]
      ],12);
    }
    upload(avatarMesh,data,true);
  }
  function camera(player) {
    const eye = vec3(player.x, 0.79, player.z);
    const pitch = player.pitch ?? 0;
    const horizontal = Math.cos(pitch);
    const at = vec3(eye[0] + Math.sin(player.yaw) * horizontal,
                    eye[1] + Math.sin(pitch),
                    eye[2] - Math.cos(player.yaw) * horizontal);
    return {eye, at};
  }
  let previousMaze=null, previousWalls=null, previousRevision;
  let previousPath=null, previousWalk=null;
  const pixelRatio=() => Math.min(window.devicePixelRatio || 1,2);
  const stencil=gl.getContextAttributes().stencil;
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(.79,.84,.80,1);
  function draw({maze,player,path=[],lightAngle=38,brightness=1}) {
    const width=Math.max(1,Math.round(canvas.clientWidth*pixelRatio()));
    const height=Math.max(1,Math.round(canvas.clientHeight*pixelRatio()));
    if (canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height; }
    gl.viewport(0,0,width,height);
    gl.useProgram(program);
    if (previousMaze!==maze || previousWalls!==maze.walls || previousRevision!==maze.revision) {
      rebuild(maze);
      previousMaze=maze; previousWalls=maze.walls; previousRevision=maze.revision;
      previousPath=null;
    }
    if (previousPath!==path) { rebuildPath(path||[],maze.width); previousPath=path; }
    const walk=player.walk||0;
    if (previousWalk!==walk) { avatar(walk); previousWalk=walk; }
    const pose=camera(player);
    const view=lookAt(pose.eye,pose.at,vec3(0,1,0));
    const projection=perspective(68,width/height,.03,90);
    const model=flatten(mult(translate(player.x,.019,player.z),rotateY(-player.yaw*180/Math.PI)));
    gl.uniformMatrix4fv(loc.uViewProjection,false,flatten(mult(projection,view)));
    gl.uniform3fv(loc.uEye,pose.eye);
    const angle=lightAngle*Math.PI/180;
    gl.uniform3fv(loc.uLight,normalize(vec3(Math.cos(angle)*.8,1,Math.sin(angle)*.8)));
    gl.uniform1f(loc.uBrightness,Math.max(0,Math.min(1.6,brightness)));
    gl.uniform2f(loc.uBounds,maze.width,maze.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
    gl.uniformMatrix4fv(loc.uModel,false,identity);
    gl.uniform1i(loc.uShadow,0);
    gl.uniform1i(loc.uFloor,1);
    renderMesh(floorMesh);
    renderMesh(pathMesh);
    gl.uniform1i(loc.uFloor,0);
    // Blend each projected silhouette once, even where triangles overlap.
    gl.uniform1i(loc.uShadow,1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    if (stencil) {
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL,0,0xff);
      gl.stencilOp(gl.KEEP,gl.KEEP,gl.INCR);
      gl.depthMask(false);
    }
    renderMesh(wallMesh); renderMesh(markerMesh);
    gl.uniformMatrix4fv(loc.uModel,false,model);
    renderMesh(avatarMesh);
    gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.uniform1i(loc.uShadow,0);
    gl.uniformMatrix4fv(loc.uModel,false,identity);
    gl.uniform1i(loc.uMasonry,1);
    renderMesh(wallMesh);
    gl.uniform1i(loc.uMasonry,0);
    renderMesh(markerMesh);
    renderPortal(maze,pose.eye);
  }
  function dispose() {
    buffers.forEach(buffer=>gl.deleteBuffer(buffer));
    gl.deleteProgram(program);
  }
  return {draw,dispose};
}
