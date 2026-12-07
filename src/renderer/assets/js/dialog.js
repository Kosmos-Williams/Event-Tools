const DialogManager = {
  activeDialog: null,

  showDialog(
    title,
    description,
    iconClass,
    buttons = [{ text: 'Понятно', secondary: false }]
  ) {
    if (this.activeDialog) {
      this.closeDialog(this.activeDialog.overlay, this.activeDialog.dialog, true);
    }

    const mainWindow = document.querySelector('.main-window');
    if (!mainWindow) {
      return;
    }

    const overlay = document.createElement('div');
    overlay.classList.add('dialog-overlay');

    const dialog = document.createElement('div');
    dialog.classList.add('dialog');

    const bgIcon = document.createElement('i');
    bgIcon.className = iconClass;

    const heading = document.createElement('h1');
    heading.textContent = title;

    const divider = document.createElement('hr');

    const desc = document.createElement('span');
    desc.textContent = description;

    const buttonsContainer = document.createElement('div');
    buttonsContainer.className = 'buttons-container';

    buttons.forEach((btn, index) => {
      const buttonEl = document.createElement('button');
      if (btn.secondary || index > 0) {
        buttonEl.classList.add('secondary');
      }
      if (btn.iconClass) {
        const btnIcon = document.createElement('i');
        btnIcon.className = btn.iconClass;
        buttonEl.appendChild(btnIcon);
      }
      buttonEl.appendChild(document.createTextNode(btn.text));

      buttonEl.addEventListener('mouseover', () => {
        window.AudioManager?.play('hover', 0.18);
      });

      buttonEl.addEventListener('click', async () => {
        window.AudioManager?.play('click', 0.28);
        this.closeDialog(overlay, dialog);
        if (typeof btn.onClick === 'function') {
          await btn.onClick();
        }
      });

      buttonsContainer.appendChild(buttonEl);
    });

    dialog.append(bgIcon, heading, divider, desc, buttonsContainer);
    mainWindow.append(overlay, dialog);
    this.activeDialog = { overlay, dialog };

    setTimeout(() => {
      overlay.classList.add('visible');
      dialog.classList.add('visible');
      window.AudioManager?.play('info', 0.32);
    }, 10);
  },

  closeActiveDialog() {
    if (!this.activeDialog) {
      return false;
    }
    this.closeDialog(this.activeDialog.overlay, this.activeDialog.dialog);
    return true;
  },

  closeDialog(overlay, dialog, immediate = false) {
    if (this.activeDialog?.dialog === dialog) {
      this.activeDialog = null;
    }

    if (immediate) {
      overlay.remove();
      dialog.remove();
      return;
    }

    overlay.classList.remove('visible');
    dialog.classList.remove('visible');
    setTimeout(() => {
      overlay.remove();
      dialog.remove();
    }, 200);
  }
};

window.DialogManager = DialogManager;
