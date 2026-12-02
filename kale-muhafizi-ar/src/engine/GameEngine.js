export class GameEngine{
  constructor(game){this.game=game;this.nextWaveIn=null;}
  async init(){}
  startWave(n){this.nextWaveIn=null;this.game.currentWave=n;this.game.enemyManager.startWave(n);this.game.uiManager.updateWave(n);}
  update(dt){
    if(this.game.gameState!=='playing')return;
    if(this.game.enemyManager.isWaveComplete()&&this.nextWaveIn===null){
      this.nextWaveIn=2.5;this.game.addScore(this.game.currentWave*100);this.game.audioManager.playWaveComplete();this.game.uiManager.showWaveComplete();
    }
    if(this.nextWaveIn!==null){this.nextWaveIn-=dt;if(this.nextWaveIn<=0)this.startWave(this.game.currentWave+1);}
  }
  reset(){this.nextWaveIn=null;}
}
