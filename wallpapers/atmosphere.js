// Arkuzo WebGL 2 world renderer. +Y up, +Z forward. Scene lengths in metres.
(() => {
  'use strict';
  const canvas=document.querySelector('canvas'), cfg=scene.defaults, snow='train' in cfg;
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,depth:true,powerPreference:'default'});
  let ready=false, paused=false, idle=false, time=0, frame=0, timer=0, previous=0, deadline=0;
  let terrain,water,sky,main,particles,shadow,depthTarget,mirrorTarget,mirrorDepth,reflection,grain;
  let fog,fogSlices=[];
  let trainX=56,blown=0,beat=0,loud=0,delay=0,seed=98674,shadowX=NaN,mirrorFresh=false;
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
  // Light and weather are a list of colours. They fade towards what the scene asks for.
  let look=new Float32Array(scene.plan(cfg)),goal=look,planned=0;
  function plan(){
    goal=scene.plan(cfg);planned=time;
    if(!ready||paused)look=new Float32Array(goal);
    if(ready&&paused)draw();
  }
  function fade(dt){
    if(time-planned>30)plan();
    const k=1-Math.exp(-dt*.7);
    for(let i=0;i<look.length;i++)look[i]+=(goal[i]-look[i])*k;
  }
  function fallback() {
    canvas.style.visibility='hidden';
    document.body.style.backgroundImage = 'url(' + (cfg.ring === false || cfg.train === false ? 'empty' : 'image') + '.webp)';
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
    // Place a baked model. Its texture position travels in the colour bytes, 12 bits each way.
    // Triangles that stay below the floor are left out.
    function prop(name,id,[x,y,z],size,yaw=0,floor=-Infinity){
      const {count:c,n:k,lo,size:s,verts,index}=models.parts[name],first=count;
      const v=new Uint16Array(models.data,verts,c*5),q=new Uint32Array(models.data,index,k);
      const co=Math.cos(yaw)*size,si=Math.sin(yaw)*size;
      for(let i=0;i<c*5;i+=5){
        const a=lo[0]+v[i]/65535*s[0],b=lo[2]+v[i+2]/65535*s[2];
        pt(x+a*co+b*si,y+(lo[1]+v[i+1]/65535*s[1])*size,z-a*si+b*co,v[i+3]<<12|v[i+4],id);
      }
      const sunk=i=>xyz[4*(first+i)+1]<floor;
      for(let i=0;i<k;i+=3)if(!(sunk(q[i])&&sunk(q[i+1])&&sunk(q[i+2])))tri(first+q[i],first+q[i+1],first+q[i+2]);
    }
    // An eroded landscape, stored as one height per grid point. Without a lift only the heights are returned.
    function field(name,c,m,lift=(u,v,h)=>h){
      const {cols,rows,box:[a,b,p,q],lo,high,data}=models.parts[name];
      const h=new Uint16Array(models.data,data,(cols+1)*(rows+1));
      let i=0;
      if(lift)grid(cols,rows,(u,v,emit)=>emit(a+(b-a)*u,lift(u,v,lo+h[i++]/65535*high),p+(q-p)*v,c,m));
      return (x,z)=>lo+high/65535*h[Math.round(Math.min(1,Math.max(0,(x-a)/(b-a)))*cols)+(cols+1)*Math.round(Math.min(1,Math.max(0,(z-p)/(q-p)))*rows)];
    }
    let firstShadow=0;
    const layers=[0];
    function shadowStart(){firstShadow=n;}
    // Scenes are built back to front. Layers are drawn in reverse, so hidden pixels are never shaded.
    function layer(){layers.push(n);}
    build({grid,box,tube,pt,tri,quad,random,noise,fbm,TAU,shadowStart,layer,prop,field});
    layers.push(n);
    // The ring is the last layer. It must not count as shore.
    if(build===scene.build&&!snow) bakeShore(xyz,inds,layers.at(-2));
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
    return {vao,n,firstShadow,layers};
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
    if(u.modelMap)gl.uniform1i(u.modelMap,9);
    if(u.surfaceMap)gl.uniform1i(u.surfaceMap,3);
    if(u.grain)gl.uniform1i(u.grain,0);
    if(u.shadowMap)gl.uniform1i(u.shadowMap,1);
    if(u.mirror)gl.uniform1i(u.mirror,2);
    if(u.fogEven)gl.uniform1i(u.fogEven,6);
    if(u.fogOdd)gl.uniform1i(u.fogOdd,7);
    if(u.billows)gl.uniform1i(u.billows,8);
    if(u.skins)gl.uniform1i(u.skins,10);
    return u;
  }

  const common=`
    uniform vec3 eye;
    uniform mat3 basis;
    uniform vec2 lens;
    uniform float t,pass,trainX,blown;
    uniform vec3 look[${look.length/3}];
    uniform vec2 resolution;
    uniform sampler2D grain,surfaceMap,detailMap,modelMap;
    precision highp sampler2DArray;
    uniform sampler2DArray skins;
    ${snow?'':'float softAir=0.; // soft fog, interpolated between vertices'}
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
      // The snow scene has nothing within half a unit, which leaves far more depth precision for the train.
      return vec4(v.xy*lens,${snow?'v.z*1.0002-1.0001':'v.z*1.000012-.060001'},v.z);
    }
    // Triplanar material without seams. x: brightness, y: warmth. The stored surface directions tilt the normal.
    vec2 cover(vec3 p,inout vec3 n,float layer,float size,float bump,float far){
      vec3 w=n*n;w*=w;w/=w.x+w.y+w.z;
      p/=size;
      float lod=log2(max(far*2048./(size*lens.y*resolution.y),.7));
      vec4 a=textureLod(skins,vec3(p.zy*vec2(1.,-1.),layer),lod);
      vec4 b=textureLod(skins,vec3(p.xz,layer),lod);
      vec4 c=textureLod(skins,vec3(p.xy*vec2(1.,-1.),layer),lod);
      vec3 g=w.x*vec3(0.,.5-a.z,a.y-.5)+w.y*vec3(b.y-.5,0.,b.z-.5)+w.z*vec3(c.y-.5,.5-c.z,0.);
      n=normalize(n+(g-dot(g,n)*n)*bump);
      return vec2(a.r*w.x+b.r*w.y+c.r*w.z,a.a*w.x+b.a*w.y+c.a*w.z-.5);
    }
  `+scene.common;
  const vert=common+`
    layout(location=0) in vec3 position;
    layout(location=1) in vec4 tint;
    layout(location=2) in vec3 vNormal;
    out vec3 world,color,smoothNormal;
    ${snow?'':'out float vertexAir;'}
    flat out int mat;
    void main(){
      mat=int(tint.a*255.+.5);
      world=movePoint(position,mat);
      color=tint.rgb;
      if(mat>=20){
        ivec3 b=ivec3(tint.rgb*255.+.5);
        color=vec3((float(b.r*16+b.g/16)+.5)/4096.,(float(b.g%16*256+b.b)+.5)/4096.,0.);
      }
      ${snow?'':'vertexAir=pass<1.5?airAt(world,mat):0.;'}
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
    float coverage=1.;
    float cutout(float a,float edge){
      float c=(a-edge)/max(fwidth(a),.02)+.5;
      if(c<=0.)discard;
      return min(c,1.);
    }
    // One of four photographed firs, half of them mirrored. Mipmaps thin the needles out, the factor fills them again.
    float crown(vec3 uv){
      float k=floor(uv.z*255.+.5);
      vec4 fir=texture(detailMap,vec2((mod(k,4.)+(mod(k,8.)<4.?uv.x:1.-uv.x))*.25,1.-uv.y));
      coverage=cutout(fir.a*1.25,.42);
      return fir.g;
    }`;
  const frag=base+(snow?crownGLSL:"")+`
    in vec3 world,color,smoothNormal;
    ${snow?'':'in float vertexAir;'}
    flat in int mat;
    void main(){
      ${snow?'':'softAir=vertexAir;'}
      vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
      if((mat==1 || mat==2 || mat==${snow?6:8}) && dot(smoothNormal,smoothNormal)>.02){
        vec3 smoothN=normalize(smoothNormal);
        normal=normalize(mix(normal,smoothN*sign(dot(normal,smoothN)),.96));
      }
      if(dot(normal,eye-world)<0.)normal=-normal;
      ${snow?`
        if(mat==8){
          float dust=crown(color);
          pixel=vec4(finishColor(forest(world,color.b,dust)),coverage);
          return;
        }
        if(mat==7){
          vec4 bough=texture(surfaceMap,color.rg);
          float edge=cutout(bough.a,.43);
          vec3 shaded=needles(world,bough.rgb,color.b);
          pixel=vec4(finishColor(shaded),edge);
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
    void main(){
      vec3 c=atmosphere(normalize(ray));
      ${snow?'c=throughMist(c,eye+ray*1400.);':''}
      pixel=vec4(finishColor(c+halo(normalize(ray),1.e4)),1.);
    }
  `;
  // A wind field moves individual camera-facing particles through a world-space volume.
  const forwardOffset='.39';
  const weatherV=common+`
    out vec2 local;
    out float opacity;
    out vec3 tint,puff;
    float rand(inout uint x){x^=x<<13;x^=x>>17;x^=x<<5;return float(x)/4294967296.;}
    void main(){
      uint seed=uint(gl_InstanceID+1)*2654435761u;
      float a=rand(seed),b=rand(seed),c=rand(seed),d=rand(seed);
      local=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;
      tint=vec3(.84,.9,1.);puff=vec3(0.);
      vec3 bounds=vec3(32.,19.,25.);
      if(${!snow} && a>.24)bounds=vec3(49.,22.,56.);
      vec3 velocity;
      float phase=6.28*d;
      `+(snow?`
        velocity=vec3(-.5*(c-.5),-.68-.6*d,.15);
        vec3 sway=vec3(.39*sin(phase+t*1.25),.095*cos(t+phase),.27*cos(phase+t*.8));
      `:`
        velocity=vec3(-.72-.61*c,-9.-7.*d,.31);
        vec3 sway=vec3(.19*sin(t*1.2+phase),0.,0.);
      `)+`
      vec3 rel=mod(vec3(a,b,c)*bounds+t*velocity+${snow?'vec3(-blown,0.,0.)+':''}sway-eye,bounds)-bounds*.5;
      rel.z+=bounds.z*${forwardOffset};
      float dist=length(rel);
      float depth=dot(basis[2],rel);
      float fade=1.-smoothstep(.72,1.,max(max(abs(rel.x)/bounds.x,abs(rel.y)/bounds.y),abs(rel.z/bounds.z-${forwardOffset}))*2.);
      fade*=smoothstep(.65,2.1,depth);
      vec2 offset;
      `+(snow?`
        // A storm brings bigger flakes, drawn out along their path by the wind.
        float storm=STORM;
        float radius=(.007+.013*d*d+.001*dist)*(1.+.45*storm);
        offset=local*radius;
        rel+=local.y*storm*.0055*vec3(-GUST*1.1*(.5+c),-1.-b,0.)*(.3+1.2*a);
        opacity=(.27+.34*d+.2*storm)*fade;
        tint*=min(vec3(1.05),sqrt(TINT));
      `:`
        float speed=length(velocity);
        float blur=1.-smoothstep(1.4,5.,depth);
        offset=local*vec2(.0016+.00042*dist+.004*blur,speed*(.003+.005*c)+.0036*dist);
        offset.x+=offset.y*(velocity.x+.23*cos(t*1.2+phase))/velocity.y;
        float radial=abs(length((eye+rel).xy-center)-3.09);
        float scatter=ringPower()*exp(-radial*1.7-abs(eye.z+rel.z)*.76);
        tint=mix(vec3(.69,.78,.88)*sqrt(LIGHT),ringColor,clamp(scatter*1.9,0.,1.));
        opacity=(.04+.09*d+.48*scatter)*fade*(1.-blur*.64);
      `)+`
      gl_Position=project(eye+rel+basis[0]*offset.x+basis[1]*offset.y);
      opacity*=smoothstep(.0,.24,eye.y+rel.y+groundOffset);
      ${snow?'':`
      // After the rain come spray and steam, then sparks that peel off the ring and drift up with the wind.
      int extra=gl_InstanceID-int(rain*675.);
      if(extra>=0&&extra<${scene.puffs+scene.steam}){
        vec4 p=cloudlet(extra,vec4(a,b,c,d),tint,opacity);
        // Spray is torn upwards, steam and mist stay round.
        puff=vec3(extra<${scene.burst}?1.9:1.,a*7.+.13*t*(b-.5),c*5.);
        gl_Position=project(p.xyz+p.w*(basis[0]*local.x+basis[1]*local.y*puff.x));
      }else if(extra>=0){
        float life=fract(b+t*(.06+.08*c)),angle=6.2832*a;
        vec3 p=vec3(center+3.09*vec2(cos(angle),sin(angle)),0.);
        p.x+=-1.5*life*(.4+d)+.16*sin(t*1.3+phase)*life;
        p.y+=life*(.7+1.9*d);
        p.z+=(c-.5)*2.6*life+.14*cos(t*1.1+phase)*life;
        rel=p-eye;
        float size=(.007+.013*d*d)*(1.-.45*life)+.00042*length(rel);
        gl_Position=project(p+basis[0]*local.x*size*1.6+basis[1]*local.y*size*1.9);
        tint=ringColor*1.35+sqrt(ringColor)*.42*(1.-life);
        opacity=smoothstep(0.,.06,life)*(1.-life*life)*(.8+.2*sin(t*(5.+6.*c)+phase))*min(1.,1.4*ringPower())*step(.02,p.y);
      }`}
    }`;
  const weatherF=`
    in vec2 local;
    in float opacity;
    in vec3 tint,puff;
    uniform sampler2D detailMap;
    out vec4 pixel;
    void main(){
      ${snow?'':`if(puff.x>0.){
        float body=1.-dot(local,local);
        if(body<=0.)discard;
        pixel=vec4(tint,opacity*body*smoothstep(.1,.75,body*.6+1.5*texture(detailMap,local*vec2(.3,.2)*puff.x+puff.yz).g-.62));
        return;
      }`}
      pixel=vec4(tint,opacity*${snow?'max(0.,exp(-3.2*dot(local,local))-.04)':'exp(-3.1*local.x*local.x)*(1.-smoothstep(.24,1.,abs(local.y)))'});
    }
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
    if(u.blown)gl.uniform1f(u.blown,blown);
    if(u.beat)gl.uniform1f(u.beat,beat);
    if(u['look[0]'])gl.uniform3fv(u['look[0]'],look);
    for(const key of opts) if(u[key]){
      if(key==='ringColor'){
        const rgb=parseInt(cfg[key].slice(1),16);
        gl.uniform3f(u[key],(rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255);
      }else gl.uniform1f(u[key],Number(cfg[key]));
    }
  }
  function render(m,depthOnly=false){
    gl.bindVertexArray(m.vao);
    // Only local geometry contributes to the shadow atlas.
    if(depthOnly)gl.drawElements(gl.TRIANGLES,m.n-m.firstShadow,gl.UNSIGNED_INT,m.firstShadow*4);
    else for(let i=m.layers.length-1;i>0;i--)
      gl.drawElements(gl.TRIANGLES,m.layers[i]-m.layers[i-1],gl.UNSIGNED_INT,m.layers[i-1]*4);
    gl.bindVertexArray(null);
  }
  // Tiling 3D noise for the mist: red has broad billows, green finer curls.
  function bakeBillows(){
    const N=64,out=new Uint8Array(N*N*N*2);
    [[4,0],[9,1]].forEach(([cells,channel])=>{
      const spots=Float32Array.from({length:cells**3*3},()=>random());
      for(let z=0,at=channel;z<N;z++)for(let y=0;y<N;y++)for(let x=0;x<N;x++,at+=2){
        const u=x/N*cells,v=y/N*cells,w=z/N*cells,a=Math.floor(u),b=Math.floor(v),c=Math.floor(w);
        // A smooth minimum rounds the creases where two billows meet.
        let near=0;
        for(let k=c-1;k<c+2;k++)for(let j=b-1;j<b+2;j++)for(let i=a-1;i<a+2;i++){
          const s=3*((i+cells)%cells+cells*((j+cells)%cells+cells*((k+cells)%cells)));
          const dx=i+spots[s]-u,dy=j+spots[s+1]-v,dz=k+spots[s+2]-w;
          near+=Math.exp(-7*(dx*dx+dy*dy+dz*dz));
        }
        out[at]=255*Math.min(1,Math.max(0,.82+.21*Math.log(near)));
      }
    });
    gl.activeTexture(gl.TEXTURE8);
    const volume=gl.TEXTURE_3D;gl.bindTexture(volume,gl.createTexture());
    gl.texImage3D(volume,0,gl.RG8,N,N,N,0,gl.RG,gl.UNSIGNED_BYTE,out);
    gl.texParameteri(volume,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(volume,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  }
  const FOG_W=240,FOG_H=136,FOG_SLICES=32;
  function createFog(){
    bakeBillows();
    // Half floats keep the running sum free of banding. RGBA8 is the fallback.
    const format=gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float')?gl.RGBA16F:gl.RGBA8;
    const sheets=[6,7].map(slot=>{
      gl.activeTexture(gl.TEXTURE0+slot);
      const id=gl.createTexture(),array=gl.TEXTURE_2D_ARRAY;gl.bindTexture(array,id);
      gl.texStorage3D(array,1,format,FOG_W,FOG_H,FOG_SLICES/2);
      for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(array,p,gl.LINEAR);
      for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(array,p,gl.CLAMP_TO_EDGE);
      return id;
    });
    fogSlices=Array.from({length:FOG_SLICES},(_,i)=>{
      const target=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,sheets[i&1],0,i>>1);
      checkTarget();
      return target;
    });
    fog=program(skyV,common+scene.fog);
  }
  function fillFog(){
    camera(0);
    gl.viewport(0,0,FOG_W,FOG_H);gl.disable(gl.DEPTH_TEST);
    bind(fog,0,FOG_W,FOG_H);
    // Even and odd slices live in separate textures, so a slice can read the one in front of it.
    for(let i=0;i<FOG_SLICES;i++){
      gl.bindFramebuffer(gl.FRAMEBUFFER,fogSlices[i]);
      gl.uniform1i(fog.nearer,i&1?6:7);gl.uniform1f(fog.slice,i);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.enable(gl.DEPTH_TEST);
  }
  function paint(pass,w,h) {
    camera(pass);
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    bind(main,pass,w,h);
    // Smooth the cut-out needles with the canvas' own multisampling.
    if(snow)gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    render(terrain);
    if(snow)gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    if(!pass && water)render(water);
    bind(sky,pass,w,h);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  // reuse: the mirrored rocks and clouds, or the mist, barely move, so half the frame rate is enough.
  function draw(reuse){
    if(!ready)return;
    const w=canvas.width,h=canvas.height;
    if(snow){
      // Only the train casts a moving shadow. Tree sway stays below one shadow texel.
      const at=cfg.train?trainX:800;
      if(!(Math.abs(at-shadowX)<.6)){
      shadowX=at;
      gl.bindFramebuffer(gl.FRAMEBUFFER,depthTarget);
      gl.viewport(0,0,2048,2048);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.7,2);
      bind(shadow,2,2048,2048);render(terrain,true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      if(reuse&&mirrorFresh)mirrorFresh=false;
      else{mirrorFresh=true;fillFog();}
    }else if(reuse&&mirrorFresh)mirrorFresh=false;
    else{
      mirrorFresh=true;
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,mirrorTarget);
      paint(1,w>>1,h>>1);
      gl.bindTexture(gl.TEXTURE_2D,reflection);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    paint(0,w,h);
    const n=Math.floor(snow?look[scene.flakes]*14000:cfg.rain*675+scene.puffs+(cfg.ring?scene.steam+cfg.embers*3:0));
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
    previous=now;time+=dt;fade(dt);
    if('pulse' in cfg)beat+=((cfg.pulse?loud*.75:0)-beat)*Math.min(1,dt*(loud*.75>beat?22:5));
    if(snow)blown+=dt*scene.gust(cfg,look);
    if(snow&&cfg.train){
      if(delay>0) delay-=dt;
      else trainX-=dt*(1.3+cfg.speed*.082);
      if(trainX< -165){trainX=171;delay=cfg.interval;}
    }
    draw(!idle&&cfg.fps>=48);
    const budget=1000/(idle?24:cfg.fps);
    deadline=Math.max(now,(deadline||now)+budget);
    timer=setTimeout(schedule,Math.max(0,deadline-performance.now()-4));
  }
  function restart(){stop();online();if(ready&&!paused)plan();schedule();}
  function option({id,value}){
    if(id==='location')return window.Sky?.place(value);
    if(!Object.hasOwn(cfg,id))return;
    if(id==='ringColor'){
      if(!/^#[0-9a-f]{6}$/i.test(value))return;
      cfg[id]=value;
    }else if(scene.choices?.[id])cfg[id]=scene.choices[id].includes(value)?value:scene.choices[id][0];
    else if(typeof cfg[id]==='boolean')cfg[id]=value===true||value==='true'||value===1;
    else if(Number.isFinite(+value))cfg[id]=Math.max(id==='fps'?24:0,Math.min(120,+value));
    if(id==='train'&&cfg.train){trainX=56;delay=0;}
    online();plan();
    if(!ready)fallback();
  }
  function online(){window.Sky?.run(ready&&!paused&&!document.hidden&&cfg.weather==='Auto (Live)');}
  window.Sky?.listen(plan);
  if(window.octos?.UserOptions){
    const settings=new octos.UserOptions();
    settings.on('load',option);settings.on('change',option);
  }
  window.arkuzo?.onPause(v=>{paused=v;restart();});
  window.arkuzo?.onIdle(v=>{idle=v;});
  window.arkuzo?.onOverlay?.(o=>{if(o?.weatherLocation)window.Sky?.place(o.weatherLocation,true);});
  if('pulse' in cfg)window.arkuzo?.onAudio?.(a=>{loud=a.active?Math.max(0,a.bass*1.25-.25):0;});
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
    mirrorFresh=false;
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
  let models;
  const material=new Image(),detail=new Image();
  detail.src=snow?'firs.webp':'cloud.webp';
  if(snow)material.src='fir.webp';
  async function loadModels(){
    const [file,picture]=await Promise.all([fetch('models.bin'),fetch('models.webp')]);
    if(!file.ok||!picture.ok)throw Error('The model files are missing');
    const bytes=await file.arrayBuffer(),size=new Uint32Array(bytes,0,1)[0];
    models={parts:JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,size))),data:bytes.slice(4+size)};
    // A bitmap can be freed right after the upload, unlike an image element.
    return createImageBitmap(await picture.blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
  }
  // Photographed surfaces: brightness, slope in two directions and warmth of every point, in one texture array.
  const SKIN=1024;
  async function loadSkins(){
    const pen=new OffscreenCanvas(SKIN,SKIN).getContext('2d',{willReadFrequently:true}),array=gl.TEXTURE_2D_ARRAY;
    const all=await Promise.all(scene.skins.map(async name=>{
      const file=await fetch(name+'.webp');
      if(!file.ok)throw Error('Missing texture '+name);
      return createImageBitmap(await file.blob());
    }));
    gl.activeTexture(gl.TEXTURE10);gl.bindTexture(array,gl.createTexture());
    gl.texStorage3D(array,11,gl.RGBA8,SKIN,SKIN,all.length);
    const out=new Uint8Array(SKIN*SKIN*4),light=new Float32Array(SKIN*SKIN),wrap=SKIN-1;
    all.forEach((picture,layer)=>{
      pen.drawImage(picture,0,0,SKIN,SKIN);picture.close();
      const rgba=pen.getImageData(0,0,SKIN,SKIN).data;
      for(let i=0;i<light.length;i++)light[i]=.3*rgba[4*i]+.59*rgba[4*i+1]+.11*rgba[4*i+2];
      for(let y=0,i=0;y<SKIN;y++){
        const up=(y-1&wrap)*SKIN,down=(y+1&wrap)*SKIN;
        for(let x=0;x<SKIN;x++,i++){
          const l=x-1&wrap,r=x+1&wrap,row=y*SKIN;
          out[4*i]=light[i];
          out[4*i+1]=Math.max(0,Math.min(255,128+(light[row+l]-light[row+r])*1.4));
          out[4*i+2]=Math.max(0,Math.min(255,128+(light[up+x]-light[down+x])*1.4));
          out[4*i+3]=Math.max(0,Math.min(255,128+rgba[4*i]-rgba[4*i+2]));
        }
      }
      gl.activeTexture(gl.TEXTURE10);
      gl.texSubImage3D(array,0,0,0,layer,SKIN,SKIN,1,gl.RGBA,gl.UNSIGNED_BYTE,out);
    });
    gl.texParameteri(array,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(array);
  }
  async function init(){
    try{
      const [skin]=await Promise.all([loadModels(),detail.decode(),loadSkins(),snow&&material.decode()]);
      if(gl.isContextLost())return;
      texture(5,snow?gl.CLAMP_TO_EDGE:gl.MIRRORED_REPEAT);
      gl.texImage2D(tex,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,detail);
      gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(tex);
      if(snow){
        texture(3,gl.CLAMP_TO_EDGE);
        gl.texImage2D(tex,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,material);
        gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.generateMipmap(tex);
      }
      texture(9,gl.CLAMP_TO_EDGE);
      gl.texImage2D(tex,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,skin);skin.close();
      gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(tex);
      seed=39544;
      main=program(vert,frag);
      sky=program(skyV,skyF);
      particles=program(weatherV,weatherF);
      terrain=mesh(scene.build);models=null;
      grain=texture(0,gl.REPEAT);
      gl.texImage2D(tex,0,gl.R8,256,256,0,gl.RED,gl.UNSIGNED_BYTE,lut);
      if(snow){
        shadow=program(vert,`
          in vec3 color;
          flat in int mat;
          uniform sampler2D surfaceMap,detailMap;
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
        createFog();
      }else{
        water=mesh(scene.water);
        reflection=texture(2,gl.CLAMP_TO_EDGE);
        mirrorTarget=gl.createFramebuffer();mirrorDepth=gl.createRenderbuffer();
      }
      sizeCanvas();gl.enable(gl.DEPTH_TEST);
      shadowX=NaN;mirrorFresh=false;
      ready=true;canvas.style.visibility='visible';document.body.style.backgroundImage='none';
      draw();restart();
    }catch(error){ready=false;fallback();console.error(error);}
  }
  addEventListener('resize',()=>{if(ready){sizeCanvas();draw();}});
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();ready=false;stop();fallback();});
  canvas.addEventListener('webglcontextrestored',init);
  init();
})();
