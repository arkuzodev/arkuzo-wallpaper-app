// Arkuzo WebGL 2 world renderer. +Y up, +Z forward. Scene lengths in metres.
(() => {
  'use strict';
  const canvas=document.querySelector('canvas'), cfg=scene.defaults, snow='train' in cfg;
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,depth:true,powerPreference:'default'});
  let ready=false, paused=false, idle=false, time=0, frame=0, timer=0, previous=0, deadline=0;
  let terrain,water,sky,main,particles,shadow,depthTarget,mirrorTarget,mirrorDepth,reflection,grain;
  let trainX=43,delay=0,seed=98674;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const TAU=Math.PI*2;
  const lut=Uint8Array.from({length:65536},()=>random()*256);
  function noise(x,z) {
    const a=Math.floor(x),b=Math.floor(z);
    let u=x-a,v=z-b;
    u=u*u*(3-2*u);v=v*v*(3-2*v);
    const at=(i,j)=>lut[(i&255)+256*(j&255)];
    return ((at(a,b)*(1-u)+at(a+1,b)*u)*(1-v)+(at(a,b+1)*(1-u)+at(a+1,b+1)*u)*v)/255;
  }
  function fbm(x,z,n=5) {
    let v=0,a=.52;
    for(let i=0;i<n;i++) {
      v+=a*(noise(x,z)-.5);
      const q=1.69*x-1.23*z;
      z=1.23*x+1.69*z; x=q; a*=.52;
    }
    return v;
  }
  function fallback() {
    canvas.style.visibility='hidden';
    document.body.style.backgroundImage = 'url(' + (cfg.ring === false || cfg.train === false ? 'empty' : 'image') + '.png)';
  }

  // Pack opaque primitives into one indexed draw. Color bytes are uploaded normalized.
  function mesh(build) {
    let buffer=new ArrayBuffer(16*65536), xyz=new Float32Array(buffer), rgba=new Uint8Array(buffer);
    let inds=new Uint32Array(196608),count=0,n=0;
    function pt(x,y,z,c,m=0) {
      if(count*16===buffer.byteLength) {
        buffer=new ArrayBuffer(buffer.byteLength*2);
        xyz=new Float32Array(buffer); const old=rgba;rgba=new Uint8Array(buffer);rgba.set(old);
      }
      const i=count*4,k=count*16+12;
      xyz[i]=x;xyz[i+1]=y;xyz[i+2]=z;
      rgba[k]=c>>16;rgba[k+1]=c>>8;rgba[k+2]=c;rgba[k+3]=m;
      return count++;
    }
    function tri(a,b,c) {
      if(n+3>inds.length){const old=inds;inds=new Uint32Array(n*2);inds.set(old);}
      inds[n++]=a;inds[n++]=b;inds[n++]=c;
    }
    function quad(a,b,c,d){tri(a,b,c);tri(c,d,a);}
    function grid(cols,rows,fn) {
      const first=count;
      for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++){
        fn(i/cols,j/rows,pt);
        if(i&&j){const k=first+j*(cols+1)+i;quad(k-cols-2,k-cols-1,k,k-1);}
      }
    }
    function box(x,y,z,w,h,d,c,m) {
      const a=count;
      for(let i=0;i<8;i++)pt(x+(i&1?w:-w)*.5,y+(i&2?h:-h)*.5,z+(i&4?d:-d)*.5,c,m);
      quad(a,a+1,a+3,a+2);quad(a+4,a+6,a+7,a+5);
      quad(a,a+2,a+6,a+4);quad(a+1,a+5,a+7,a+3);
      quad(a,a+4,a+5,a+1);quad(a+2,a+3,a+7,a+6);
    }
    function tube(a,b,r,s,c,m=0,N=6) {
      let x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
      const len=Math.hypot(x,y,z)||1;x/=len;y/=len;z/=len;
      const l=Math.hypot(x,z),u=l?z/l:1,w=l?-x/l:0;
      const start=count;
      for(let i=0;i<N;i++) {
        const co=Math.cos(TAU*i/N),si=Math.sin(TAU*i/N);
        const dx=u*co+y*w*si,dy=(z*u-x*w)*si,dz=w*co-y*u*si;
        pt(a[0]+dx*r,a[1]+dy*r,a[2]+dz*r,c,m);
        pt(b[0]+dx*s,b[1]+dy*s,b[2]+dz*s,c,m);
        const p=start+2*i,q=start+2*((i+1)%N);
        quad(p,q,q+1,p+1);
        if(i>0&&i<N-1){tri(start,q,p);tri(start+1,p+1,q+1);}
      }
    }
    let firstShadow=0,firstNear=0;
    function shadowStart(){firstShadow=n;}
    function nearStart(){firstNear=n;}
    build({grid,box,tube,pt,tri,quad,random,noise,fbm,TAU,shadowStart,nearStart});
    if(build===scene.build&&!snow) bakeShore(xyz,inds,n);
    // Average adjacent face normals by area. The rock and mountain grids share
    // vertices, while manufactured parts retain crisp corners in the shader.
    const normals=new Float32Array(count*3);
    for(let i=0;i<n;i+=3){
      const a=inds[i]*4,b=inds[i+1]*4,c=inds[i+2]*4;
      const x=xyz[b]-xyz[a],y=xyz[b+1]-xyz[a+1],z=xyz[b+2]-xyz[a+2];
      const u=xyz[c]-xyz[a],v=xyz[c+1]-xyz[a+1],w=xyz[c+2]-xyz[a+2];
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
      for(let j=0;j<3;j++){
        const k=3*inds[i+j];
        normals[k]+=nx;normals[k+1]+=ny;normals[k+2]+=nz;
      }
    }
    const packed=new Int8Array(count*4);
    for(let i=0;i<count;i++){
      const k=i*3,scale=127/(Math.hypot(normals[k],normals[k+1],normals[k+2])||1);
      packed[4*i]=Math.round(normals[k]*scale);
      packed[4*i+1]=Math.round(normals[k+1]*scale);
      packed[4*i+2]=Math.round(normals[k+2]*scale);
    }
    const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const vertices=gl.createBuffer(),indices=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    gl.bufferData(gl.ARRAY_BUFFER,rgba.subarray(0,count*16),gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,inds.subarray(0,n),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,16,0);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.UNSIGNED_BYTE,true,16,12);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,packed,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,3,gl.BYTE,true,4,0);
    gl.bindVertexArray(null);
    return {vao,n,firstShadow,firstNear};
  }
  // Rasterize the local basalt surface once for shoreline occlusion and light tests.
  function bakeShore(xyz,indices,n){
    const res=768,heights=new Uint8Array(res*res);
    for(let i=0;i<n;i+=3){
      const a=indices[i]*4,b=indices[i+1]*4,c=indices[i+2]*4;
      const ax=xyz[a]*32+384,az=xyz[a+2]*32+384;
      const bx=xyz[b]*32+384,bz=xyz[b+2]*32+384;
      const cx=xyz[c]*32+384,cz=xyz[c+2]*32+384;
      const left=Math.max(0,Math.floor(Math.min(ax,bx,cx)));
      const right=Math.min(res-1,Math.ceil(Math.max(ax,bx,cx)));
      const top=Math.max(0,Math.floor(Math.min(az,bz,cz)));
      const bottom=Math.min(res-1,Math.ceil(Math.max(az,bz,cz)));
      const det=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
      if(Math.abs(det)<.00001||right<left||bottom<top)continue;
      for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
        const s=((bz-cz)*(x+.5-cx)+(cx-bx)*(y+.5-cz))/det;
        const t=((cz-az)*(x+.5-cx)+(ax-cx)*(y+.5-cz))/det;
        if(s<0||t<0||s+t>1)continue;
        const h=xyz[a+1]*s+xyz[b+1]*t+xyz[c+1]*(1-s-t);
        const j=y*res+x;
        heights[j]=Math.max(heights[j],Math.min(255,h*85));
      }
    }
    texture(4,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,res,res,0,gl.RED,gl.UNSIGNED_BYTE,heights);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function program(vertex,fragment) {
    const id=gl.createProgram();
    function add(type,src) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,'#version 300 es\nprecision highp float;\n'+src);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(id,shader);gl.deleteShader(shader);
    }
    add(gl.VERTEX_SHADER,vertex);add(gl.FRAGMENT_SHADER,'#define FRAGMENT 1\n'+fragment);
    gl.linkProgram(id);
    if(!gl.getProgramParameter(id,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(id));
    gl.useProgram(id);
    const u={id};
    for(let i=0;i<gl.getProgramParameter(id,gl.ACTIVE_UNIFORMS);i++){
      const name=gl.getActiveUniform(id,i).name;
      u[name]=gl.getUniformLocation(id,name);
    }
    if(u.shoreHeight)gl.uniform1i(u.shoreHeight,4);
    if(u.detailMap)gl.uniform1i(u.detailMap,5);
    if(u.surfaceMap)gl.uniform1i(u.surfaceMap,3);
    if(u.grain)gl.uniform1i(u.grain,0);
    if(u.shadowMap)gl.uniform1i(u.shadowMap,1);
    if(u.mirror)gl.uniform1i(u.mirror,2);
    return u;
  }

  const common=`
    uniform vec3 eye;
    uniform mat3 basis;
    uniform vec2 lens;
    uniform float t,pass,trainX;
    uniform sampler2D grain,surfaceMap,detailMap;
    const float PI=3.14159265;
    float sat(float a){return clamp(a,0.,1.);}
    float noise2(vec2 p){
      vec2 f=fract(p);
      return textureLod(grain,(floor(p)+f*f*(3.-2.*f)+.5)/256.,0.).r;
    }
    float noise3(vec3 p){
      float z=floor(p.y),f=fract(p.y);
      vec2 q=p.xz+z*vec2(37.,113.);
      return mix(noise2(q),noise2(q+vec2(37.,113.)),f*f*(3.-2.*f));
    }
    float fb(vec2 p){
      mat2 m=mat2(1.63,1.21,-1.21,1.63);
      return .53*noise2(p)+.266*noise2(m*p)+.133*noise2(m*m*p)+.071*noise2(m*m*m*p);
    }
    vec4 project(vec3 w){
      vec3 v=transpose(basis)*(w-eye);
      return vec4(v.xy*lens,v.z*1.000012-.060001,v.z);
    }
  `+scene.common;
  const vert=common+`
    layout(location=0) in vec3 position;
    layout(location=1) in vec4 tint;
    layout(location=2) in vec3 vNormal;
    out vec3 world,color,smoothNormal;
    flat out int mat;
    void main(){
      mat=int(tint.a*255.+.5);
      world=movePoint(position,mat);
      color=tint.rgb;
      smoothNormal=vNormal;
      if(pass>1.5)gl_Position=lightClip(world);
      else gl_Position=project(world);
    }`;
  const base=common+`
    out vec4 pixel;
    vec3 finishColor(vec3 c){
      vec2 screen=(gl_FragCoord.xy-.5)/resolution-.5;
      float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
      return c*(1.-dot(screen,screen)*.34)+dither/255.;
    }
  `;
  // Use the same distant branch boundaries in the depth and color passes.
  const crownGLSL=`
    void crown(vec3 uv){
      float y=uv.y,x=uv.x*2.-1.;
      float reach=pow(max(.0,1.-y),.69);
      float row=(y+abs(x)*.167)*13.+uv.z+x*.25;
      float twig=fract(sin(floor(row)*23.+uv.z*86.+sign(x))*871.);
      float tuft=fract(row+.083*sin(x*58.+twig*7.));
      float edge=reach*(.42+.37*twig+.34*tuft);
      if(abs(x)>max(.047,edge*smoothstep(.055,.16,y)))discard;

    }`;
  const frag=base+(snow?crownGLSL:"")+`
    in vec3 world,color,smoothNormal;
    flat in int mat;
    void main(){
      vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
      if((mat==1 || mat==2) && dot(smoothNormal,smoothNormal)>.02){
        vec3 smoothN=normalize(smoothNormal);
        normal=normalize(mix(normal,smoothN*sign(dot(normal,smoothN)),.96));
      }
      if(dot(normal,eye-world)<0.)normal=-normal;
      ${snow?`
        if(mat==8)crown(color);
        if(mat==7){
          vec4 bough=texture(surfaceMap,color.rg);
          if(bough.a<.43)discard;
          vec3 shaded=needles(world,bough.rgb,color.b);
          pixel=vec4(finishColor(shaded),1.);
          return;
        }`:''}
      ${snow?'':'if(pass>.5 && world.y<0.) discard;'}
      pixel=vec4(finishColor(shade(world,normal,color,mat)+halo(normalize(world-eye),length(world-eye))),1.);
    }`;
  const skyV=common+`
    out vec3 ray;
    void main(){
      vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
      ray=basis*vec3(p/lens,1.);
      gl_Position=vec4(p,.999999,1.);
    }`;
  const skyF=base+`
    in vec3 ray;
    void main(){pixel=vec4(finishColor(atmosphere(normalize(ray))+halo(normalize(ray),1.e4)),1.);}
  `;
  // A wind field moves individual camera-facing particles through a world-space volume.
  const weatherV=common+`
    out vec2 local;
    out float opacity;
    float rand(inout uint x){x^=x<<13;x^=x>>17;x^=x<<5;return float(x)/4294967296.;}
    void main(){
      uint seed=uint(gl_InstanceID+1)*2654435761u;
      float a=rand(seed),b=rand(seed),c=rand(seed),d=rand(seed);
      local=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;
      vec3 bounds=vec3(32.,19.,25.);
      vec3 velocity;
      float phase=6.28*d;
      `+(snow?`
        velocity=vec3(-wind*.016,-.68-.45*d,.15);
        vec3 sway=vec3(.39*sin(phase+t*1.25),.095*cos(t+phase),.27*cos(phase+t*.8));
      `:`
        velocity=vec3(-2.,-12.-5.*d,.6);
        vec3 sway=vec3(.25*sin(t*1.2+phase),0.,0.);
      `)+`
      vec3 rel=mod(vec3(a,b,c)*bounds+t*velocity+sway-eye,bounds)-bounds*.5;
      float dist=length(rel);
      float depth=dot(basis[2],rel);
      float fade=1.-smoothstep(.72,1.,max(max(abs(rel.x)/16.,abs(rel.y)/9.5),abs(rel.z)/12.5));
      fade*=smoothstep(.65,2.1,depth);
      vec2 offset;
      `+(snow?`
        float radius=.007+.012*d+.001*dist;
        offset=local*radius;
        opacity=(.27+.34*d)*fade;
      `:`
        offset=local*vec2(.003+.00056*dist,.078+.058*d);
        offset.x+=offset.y*.14;
        opacity=(.14+.24*d)*fade;
      `)+`
      gl_Position=project(eye+rel+basis[0]*offset.x+basis[1]*offset.y);
      opacity*=smoothstep(.0,.24,eye.y+rel.y+groundOffset);
    }`;
  const weatherF=`
    in vec2 local;
    in float opacity;
    out vec4 pixel;
    void main(){pixel=vec4(.84,.9,1.,opacity*max(0.,exp(-3.2*dot(local,local))-.04));}
  `;
  const opts=Object.keys(cfg), axes=new Float32Array(9);
  let ex,ey,ez,lx,ly;
  function camera(pass){
    const amount=cfg.camera*.01;
    const orbit=(cfg.angle-50)*.02*scene.range+amount*.089*Math.sin(time*.121);
    const radius=scene.distance*(1+amount*.092*Math.sin(time*.095));
    const yaw=scene.yaw+(snow?orbit*(.77+.23*Math.tanh(orbit*33)):orbit);
    ex=scene.target[0]+radius*Math.sin(yaw);
    ey=scene.height+amount*scene.lift*Math.sin(time*.17);
    ez=scene.target[2]-radius*Math.cos(yaw);
    const pitch=Math.atan2(scene.target[1]-ey,radius);
    const cp=Math.cos(pitch),sp=Math.sin(pitch),cy=Math.cos(yaw),sy=Math.sin(yaw);
    const sign=pass===1?-1:1;
    ey*=sign;
    axes[0]=cy;axes[1]=0;axes[2]=sy;
    axes[3]=sy*sp;axes[4]=sign*cp;axes[5]=-cy*sp;
    axes[6]=-sy*cp;axes[7]=sp*sign;axes[8]=cy*cp;
    const aspect=canvas.width/canvas.height;
    ly=scene.focal*(1+cfg.zoom*.01)*Math.min(1,aspect/1.49);
    lx=ly/aspect;
  }
  function bind(u,pass,w,h) {
    gl.useProgram(u.id);
    gl.uniform3f(u.eye,ex,ey,ez);
    gl.uniformMatrix3fv(u.basis,false,axes);
    gl.uniform2f(u.lens,lx,ly);
    if(u.resolution)gl.uniform2f(u.resolution,w,h);
    if(u.pass)gl.uniform1f(u.pass,pass);
    if(u.t)gl.uniform1f(u.t,time);
    if(u.trainX)gl.uniform1f(u.trainX,trainX);
    for(const key of opts) if(u[key]) gl.uniform1f(u[key],Number(cfg[key]));
  }
  function render(m,depthOnly=false){
    gl.bindVertexArray(m.vao);
    // Front-to-back on the main pass. Only local geometry contributes to the shadow atlas.
    if(depthOnly)gl.drawElements(gl.TRIANGLES,m.n-m.firstShadow,gl.UNSIGNED_INT,m.firstShadow*4);
    else if(m.firstNear){
      gl.drawElements(gl.TRIANGLES,m.n-m.firstNear,gl.UNSIGNED_INT,m.firstNear*4);
      gl.drawElements(gl.TRIANGLES,m.firstNear,gl.UNSIGNED_INT,0);
    }else gl.drawElements(gl.TRIANGLES,m.n,gl.UNSIGNED_INT,0);
    gl.bindVertexArray(null);
  }
  function paint(pass,w,h) {
    camera(pass);
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    bind(main,pass,w,h);
    render(terrain);
    if(!pass && water)render(water);
    bind(sky,pass,w,h);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  function draw(){
    if(!ready)return;
    const w=canvas.width,h=canvas.height;
    if(snow){
      gl.bindFramebuffer(gl.FRAMEBUFFER,depthTarget);
      gl.viewport(0,0,2048,2048);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.7,2);
      bind(shadow,2,2048,2048);render(terrain,true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }else{
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,mirrorTarget);
      paint(1,w>>1,h>>1);
      gl.bindTexture(gl.TEXTURE_2D,reflection);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    paint(0,w,h);
    const n=Math.floor(snow?cfg.snow*140:cfg.rain*275);
    if(n){
      bind(particles,0,w,h);
      gl.depthMask(false);gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n);
      gl.disable(gl.BLEND);gl.depthMask(true);
    }
  }
  function stop(){
    clearTimeout(timer);cancelAnimationFrame(frame);
    timer=frame=previous=deadline=0;
  }
  function schedule(){
    timer=0;
    if(ready&&!paused&&!document.hidden)frame=requestAnimationFrame(animate);
  }
  function animate(now){
    frame=0;
    if(paused||document.hidden||!ready)return;
    const dt=previous?Math.min(.1,(now-previous)/1000):0;
    previous=now;time+=dt;
    if(snow&&cfg.train){
      if(delay>0) delay-=dt;
      else trainX-=dt*(1.3+cfg.speed*.082);
      if(trainX< -165){trainX=171;delay=cfg.interval;}
    }
    draw();
    const budget=1000/(idle?24:cfg.fps);
    deadline=Math.max(now,(deadline||now)+budget);
    timer=setTimeout(schedule,Math.max(0,deadline-performance.now()-4));
  }
  function restart(){stop();schedule();}
  function option({id,value}){
    if(!Object.hasOwn(cfg,id))return;
    if(typeof cfg[id]==='boolean')cfg[id]=value===true||value==='true'||value===1;
    else if(Number.isFinite(+value))cfg[id]=Math.max(id==='fps'?24:0,Math.min(120,+value));
    if(id==='train'&&cfg.train){trainX=43;delay=0;}
    if(!ready)fallback();
    else if(paused)draw();
  }
  if(window.octos?.UserOptions){
    const settings=new octos.UserOptions();
    settings.on('load',option);settings.on('change',option);
  }
  window.arkuzo?.onPause(v=>{paused=v;restart();});
  window.arkuzo?.onIdle(v=>{idle=v;});
  document.addEventListener('visibilitychange',restart);
  if(!gl)return fallback();
  const tex=gl.TEXTURE_2D;
  function texture(slot,wrap){
    gl.activeTexture(gl.TEXTURE0+slot);
    const id=gl.createTexture();gl.bindTexture(tex,id);
    gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(tex,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(tex,gl.TEXTURE_WRAP_S,wrap);
    gl.texParameteri(tex,gl.TEXTURE_WRAP_T,wrap);
    return id;
  }
  function checkTarget(){
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete render target');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }
  function sizeCanvas(){
    canvas.width=Math.max(2,Math.round(innerWidth*devicePixelRatio));
    canvas.height=Math.max(2,Math.round(innerHeight*devicePixelRatio));
    if(snow)return;
    const w=canvas.width>>1,h=canvas.height>>1;
    gl.bindFramebuffer(gl.FRAMEBUFFER,mirrorTarget);
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(tex,reflection);
    gl.texImage2D(tex,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tex,reflection,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,mirrorDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,mirrorDepth);
    checkTarget();
  }
  const material=new Image(),detail=new Image();
  detail.src=snow?'alpine.png':'cloud.png';
  material.src=snow?'fir.png':'basalt.png';
  async function init(){
    try{
      await Promise.all([material.decode(),detail.decode()]);
      if(gl.isContextLost())return;
      texture(5,gl.MIRRORED_REPEAT);
      gl.texImage2D(tex,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,detail);
      gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(tex);
      texture(3,snow?gl.CLAMP_TO_EDGE:gl.REPEAT);
      gl.texImage2D(tex,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,material);
      gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(tex);
      seed=39544;
      main=program(vert,frag);
      sky=program(skyV,skyF);
      particles=program(weatherV,weatherF);
      terrain=mesh(scene.build);
      grain=texture(0,gl.REPEAT);
      gl.texImage2D(tex,0,gl.R8,256,256,0,gl.RED,gl.UNSIGNED_BYTE,lut);
      if(snow){
        shadow=program(vert,`
          in vec3 color;
          flat in int mat;
          uniform sampler2D surfaceMap;
          ${crownGLSL}
          void main(){if(mat==8)crown(color);if(mat==7 && texture(surfaceMap,color.rg).a<.45)discard;}
        `);
        depthTarget=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,depthTarget);
        const depth=texture(1,gl.CLAMP_TO_EDGE);
        gl.texImage2D(tex,0,gl.DEPTH_COMPONENT24,2048,2048,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
        gl.texParameteri(tex,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(tex,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,tex,depth,0);
        gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);checkTarget();
      }else{
        water=mesh(scene.water);
        reflection=texture(2,gl.CLAMP_TO_EDGE);
        mirrorTarget=gl.createFramebuffer();mirrorDepth=gl.createRenderbuffer();
      }
      sizeCanvas();gl.enable(gl.DEPTH_TEST);
      ready=true;canvas.style.visibility='visible';document.body.style.backgroundImage='none';
      draw();restart();
    }catch(error){ready=false;fallback();console.error(error);}
  }
  addEventListener('resize',()=>{if(ready){sizeCanvas();draw();}});
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();ready=false;stop();fallback();});
  canvas.addEventListener('webglcontextrestored',init);
  init();
})();
