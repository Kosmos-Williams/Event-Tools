const AudioManager = {
  sounds: {
    hover: new Audio('./assets/sounds/hover.wav'),
    click: new Audio('./assets/sounds/click.wav'),
    info: new Audio('./assets/sounds/info.wav')
  },
  isMute: false,

  play(soundName, volume = 0.02) {
    if (this.isMute) {
      return;
    }

    const sound = this.sounds[soundName];
    if (!sound) {
      return;
    }

    sound.currentTime = 0;
    sound.volume = volume;
    sound.play().catch(() => {});
  },

  setMute(isMute, shouldSave = true) {
    this.isMute = Boolean(isMute);

    const soundOnButton = document.getElementById('sound-on-button');
    const soundOffButton = document.getElementById('sound-off-button');
    if (soundOnButton && soundOffButton) {
      soundOnButton.classList.toggle('active', !this.isMute);
      soundOffButton.classList.toggle('active', this.isMute);
      soundOnButton.setAttribute('aria-pressed', String(!this.isMute));
      soundOffButton.setAttribute('aria-pressed', String(this.isMute));
    }

    if (shouldSave) {
      window.SettingsUI?.save({ soundEnabled: !this.isMute });
    }
  }
};

window.AudioManager = AudioManager;
