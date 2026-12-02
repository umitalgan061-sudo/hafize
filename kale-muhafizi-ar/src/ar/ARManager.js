export class ARManager{
  constructor(game){this.game=game;this.stream=null;}
  async init(){
    this.videoElement=document.createElement('video');this.videoElement.muted=true;this.videoElement.playsInline=true;this.videoElement.autoplay=true;
    Object.assign(this.videoElement.style,{position:'fixed',inset:'0',width:'100%',height:'100%',objectFit:'cover',zIndex:'0',pointerEvents:'none'});
    document.body.prepend(this.videoElement);
  }
  async setVideoStream(stream){
    this.stop();this.stream=stream;this.videoElement.srcObject=stream;
    try{
      await this.videoElement.play();
      if(!this.videoElement.videoWidth)throw Error('Kamera görüntüsü alınamadı.');
      return this.videoElement;
    }catch(e){this.stop();throw e;}
  }
  // Convert MediaPipe frame coordinates through the visible object-fit:cover crop.
  screenPoint(x,y){
    const video=this.videoElement,w=video.videoWidth,h=video.videoHeight;if(!w||!h)return null;
    const s=Math.max(innerWidth/w,innerHeight/h);
    return {x:x*w*s+(innerWidth-w*s)/2,y:y*h*s+(innerHeight-h*s)/2};
  }
  getVideoElement(){return this.videoElement;}
  stop(){this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;if(this.videoElement)this.videoElement.srcObject=null;}
  update(){}
  cleanup(){this.stop();this.videoElement?.remove();}
}
