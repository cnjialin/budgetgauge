// WebGL cube coordinates: horizontal axis, vertical axis, face normal.
const faces=[
 [[0,0,-1],[0,-1,0],[1,0,0]],[[0,0,1],[0,-1,0],[-1,0,0]],
 [[1,0,0],[0,0,1],[0,1,0]],[[1,0,0],[0,0,-1],[0,-1,0]],
 [[1,0,0],[0,-1,0],[0,0,1]],[[-1,0,0],[0,-1,0],[0,0,-1]]
];
const size=768;
const halfFov=Math.tan(55*Math.PI/360);
export function buildSphere(scene,time,location,ratio,solar){
 const {gl}=scene,texture=gl.createTexture(),target=gl.TEXTURE_CUBE_MAP;
 const framebuffer=gl.createFramebuffer();
 try{
 gl.activeTexture(gl.TEXTURE1);gl.bindTexture(target,texture);
 for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(target,param,gl.LINEAR);
 for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(target,param,gl.CLAMP_TO_EDGE);
 for(let i=0;i<6;i++)gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 gl.activeTexture(gl.TEXTURE0);
 // Reuse the app programs and buffers with a separate square render target.
 // Face focal length is size/2. The normal view uses a 55° short-axis FOV.
 const planetScale=size*halfFov/Math.min(scene.canvas.width,scene.canvas.height);
 const canvas={width:size,height:size};
 const galaxy=scene.galaxy?.ready&&Object.assign(Object.create(scene.galaxy),{canvas,surface:{canvas,targetFramebuffer:framebuffer}});
 const stars=scene.stars&&Object.assign(Object.create(scene.stars),{canvas});
 for(const [i,[right,up,forward]] of faces.entries()){
  const face=gl.TEXTURE_CUBE_MAP_POSITIVE_X+i;
  gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,face,texture,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Cube framebuffer unavailable');
  const matrix=scale=>forward.flatMap((v,j)=>[scale*right[j],scale*up[j],-v]);
  // Inverse projection for the galaxy, forward projection for the points.
  gl.viewport(0,0,size,size);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  if(galaxy)galaxy.draw(null,matrix(1/halfFov),0,512,512,time,location.lat,location.lon);
  if(stars)stars.draw(null,matrix(halfFov),0,size/ratio,size/ratio);
  if(solar)scene.solar.draw(solar,matrix(halfFov),0,size/ratio,size/ratio,halfFov,planetScale);
 }
 return texture;
 }catch(error){
  gl.deleteTexture(texture);throw error;
 }finally{
 gl.activeTexture(gl.TEXTURE0);
 // The shared galaxy framebuffer changed size during capture.
 if(scene.galaxy)scene.galaxy.targetWidth=scene.galaxy.targetHeight=0;
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(framebuffer);
 }
}
