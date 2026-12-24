const VERTEX='attribute vec2 position;varying vec2 uv;void main(){uv=position*.5+.5;gl_Position=vec4(position,0.,1.);}';
const FRAGMENT=`
precision highp float;
varying vec2 uv;
uniform sampler2D image;
uniform bool outside;
uniform vec3 outsideColor;
uniform vec4 lens; // center in CSS pixels, radius, strength
uniform vec2 viewSize;
uniform vec2 axis;
uniform vec2 scales;
uniform float spread;
uniform vec3 tuning;
uniform samplerCube skyCube;
uniform mat3 camera;
uniform bool useSphere;
vec4 sphericalImage(vec2 delta,float d,float bend,float arc,float spacing){
  float f=min(viewSize.x,viewSize.y)/(2.*tan(radians(27.5)));
  vec2 centerPx=(lens.xy-.5*viewSize)*vec2(1.,-1.);
  vec3 center=normalize(vec3(centerPx,f));
  vec3 radial=vec3(delta.x,-delta.y,0.)/d;
  vec3 tangent=normalize(radial-center*dot(center,radial));
  vec3 raw=vec3(centerPx,f)+d*radial;
  float a=atan(dot(raw,tangent),dot(raw,center));
  // Continue the log deflection as an angle past the edge of the view.
  float theta=a*(1.+bend/d);
  vec3 dir=camera*(cos(theta)*center+sin(theta)*tangent);
  vec3 stepDir=camera*(cos(theta)*tangent-sin(theta)*center)*(spacing*a/d);
  vec4 color=textureCube(skyCube,dir);
  vec4 neighbors=max(textureCube(skyCube,dir-stepDir),textureCube(skyCube,dir+stepDir));
  color=max(color,neighbors*.72);
  return color*(1.+.55*arc*(1.-color.a));
}

void main(){
  vec2 source=uv;
  float visibility=1.; vec4 sphereColor=vec4(0.);float blend=0.;
  vec2 radialStep=vec2(0.);
  float arc=0.;
  if(lens.z>0.){
    vec2 delta=vec2(uv.x,1.-uv.y)*viewSize-lens.xy;
    vec2 local=vec2(dot(delta,axis),dot(delta,vec2(-axis.y,axis.x)))/scales;
    float r=lens.z, d=length(local);
    float reach=tuning.x;
    if(d>r && d<r+reach){
      // Screen-space version of the logarithmic deflection in black-hole-lens.
      // Negative source distances reveal an inverted image across the center.
      float weight=1.-smoothstep(tuning.z,1.,(d-r)/reach);
      float bend=tuning.y*2.08*r*log(max(0.0001,1.-r/(r+(d-r)/spread)))*weight*lens.w;
      vec2 direction=vec2(delta.x,-delta.y)/d/viewSize;
      source+=direction*bend;
      // Sample along the compressed radial axis to keep thin arcs visible.
      arc=weight*lens.w*min(1.,tuning.y*3.);
      radialStep=direction*min(1.6,.42*r/(d-r))*arc;
      // No sky beyond the viewport texture. Suppress clamped edge streaks.
      if(useSphere && arc>0.){
        sphereColor=sphericalImage(delta,d,bend,arc,length(radialStep*viewSize));
        blend=max(1.-smoothstep(.84,1.,(d-r)/reach),1.-smoothstep(0.,4.,min(min(source.x,source.y),min(1.-source.x,1.-source.y))*min(viewSize.x,viewSize.y)));
      }
      vec2 edge=min(source,1.-source)*viewSize;
      visibility=smoothstep(0.,2.,min(edge.x,edge.y));
    }
  }
  vec4 c=texture2D(image,source);
  if(arc>0.){
    vec4 neighbors=max(texture2D(image,source-radialStep),texture2D(image,source+radialStep));
    c=max(c,neighbors*.72);
    c*=1.+.55*arc*(1.-c.a);
  }
  c=mix(c*visibility,sphereColor,blend);
  gl_FragColor=outside?vec4(outsideColor*c.a,c.a):c;
}`;
// The sky is rendered once into a GPU texture. A stencil matching the actual
// wave surface selects original/theme color without reading pixels back.
export class SkyWaterComposite{
 constructor(gl){
  this.gl=gl;
  const compile=(type,source)=>{const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader));return shader;};
  this.vertex=compile(gl.VERTEX_SHADER,VERTEX);this.fragment=compile(gl.FRAGMENT_SHADER,FRAGMENT);this.program=gl.createProgram();
  gl.attachShader(this.program,this.vertex);gl.attachShader(this.program,this.fragment);gl.linkProgram(this.program);
  if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(this.program));
  this.position=gl.getAttribLocation(this.program,'position');this.outside=gl.getUniformLocation(this.program,'outside');this.color=gl.getUniformLocation(this.program,'outsideColor');
  gl.useProgram(this.program);
   gl.uniform1i(gl.getUniformLocation(this.program,'image'),0);
  gl.uniform1i(gl.getUniformLocation(this.program,'skyCube'),1);
  // A complete sampler is required even when the sphere branch is off.
  gl.activeTexture(gl.TEXTURE1);
  {
   this.placeholder=gl.createTexture();gl.bindTexture(gl.TEXTURE_CUBE_MAP,this.placeholder);
   for(let i=0;i<6;i++)gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  }
  gl.activeTexture(gl.TEXTURE0);
  this.useSphere=gl.getUniformLocation(this.program,'useSphere');
  this.camera=gl.getUniformLocation(this.program,'camera');
  this.spread=gl.getUniformLocation(this.program,'spread');
  this.tuning=gl.getUniformLocation(this.program,'tuning');
  this.lens=gl.getUniformLocation(this.program,'lens');
  this.viewSize=gl.getUniformLocation(this.program,'viewSize');
  this.axis=gl.getUniformLocation(this.program,'axis');
  this.scales=gl.getUniformLocation(this.program,'scales');
  this.quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  this.mask=gl.createBuffer();this.texture=gl.createTexture();this.framebuffer=gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D,this.texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 }
 begin(width,height){
  const gl=this.gl;
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);
  if(this.width!==width||this.height!==height){
   gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.texture,0);
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Sky framebuffer unavailable');
   this.width=width;this.height=height;
  }
  gl.disable(gl.STENCIL_TEST);gl.colorMask(true,true,true,true);gl.viewport(0,0,width,height);
 }
 finish(points,width,height,outsideColor='#00105c',lens,cube){
  const gl=this.gl,count=points.length-2,farLeft=points[0],farRight=points[points.length-1];
  if(!this.maskData||this.maskData.length!==count*4){this.maskData=new Float32Array(count*4);gl.bindBuffer(gl.ARRAY_BUFFER,this.mask);gl.bufferData(gl.ARRAY_BUFFER,this.maskData.byteLength,gl.DYNAMIC_DRAW);}
  for(let i=0;i<count;i++){
   const p=points[i+1],t=count>1?i/(count-1):0,farX=farLeft.x+(farRight.x-farLeft.x)*t,farY=farLeft.y+(farRight.y-farLeft.y)*t;
   const offset=i*4;this.maskData[offset]=p.x*2/width-1;this.maskData[offset+1]=1-p.y*2/height;
   this.maskData[offset+2]=farX*2/width-1;this.maskData[offset+3]=1-farY*2/height;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,this.width,this.height);
  gl.clearColor(0,0,0,0);gl.clearStencil(0);gl.stencilMask(255);gl.clear(gl.COLOR_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_CUBE_MAP,cube||this.placeholder);
  gl.useProgram(this.program);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);
  if(lens){
   gl.uniform1f(this.spread,lens.spread);
   gl.uniform1i(this.useSphere,lens.sphere?1:0);
   if(lens.sphere)gl.uniformMatrix3fv(this.camera,false,lens.camera);
   gl.uniform3f(this.tuning,lens.range,lens.power,lens.core);
   gl.uniform4f(this.lens,lens.x,lens.y,lens.r,lens.strength);
   gl.uniform2f(this.viewSize,width,height);
   gl.uniform2f(this.axis,Math.cos(lens.angle),Math.sin(lens.angle));
   gl.uniform2f(this.scales,1/Math.sqrt(lens.stretch),lens.stretch);
  }else gl.uniform4f(this.lens,0,0,0,0);
  const rgb=parseInt(outsideColor.slice(1),16);
   gl.uniform3f(this.color,((rgb>>16)&255)/255,((rgb>>8)&255)/255,(rgb&255)/255);
  for(let i=0;i<8;i++)gl.disableVertexAttribArray(i);
  gl.enableVertexAttribArray(this.position);gl.disable(gl.BLEND);
  gl.enable(gl.STENCIL_TEST);gl.stencilFunc(gl.ALWAYS,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);gl.colorMask(false,false,false,false);
  gl.bindBuffer(gl.ARRAY_BUFFER,this.mask);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.maskData);gl.vertexAttribPointer(this.position,2,gl.FLOAT,false,0,0);
  gl.uniform1i(this.outside,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,count*2);
  gl.colorMask(true,true,true,true);gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
  gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);gl.vertexAttribPointer(this.position,2,gl.FLOAT,false,0,0);
  gl.stencilFunc(gl.EQUAL,1,255);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.stencilFunc(gl.NOTEQUAL,1,255);
   gl.uniform1i(this.outside,1);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.disable(gl.STENCIL_TEST);
 }
 dispose(){const gl=this.gl;if(this.placeholder)gl.deleteTexture(this.placeholder);gl.deleteBuffer(this.quad);gl.deleteBuffer(this.mask);gl.deleteTexture(this.texture);gl.deleteFramebuffer(this.framebuffer);gl.deleteProgram(this.program);gl.deleteShader(this.vertex);gl.deleteShader(this.fragment);}
}
