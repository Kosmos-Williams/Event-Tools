const AppState = {
  directory: null,
  inspection: null,
  isInstalling: false,
  settings: {
    soundEnabled: true
  }
};

const SettingsUI = {
  toggleMenu() {
    const menu = DOMUtils.getElement('settings-menu');
    const button = DOMUtils.getElement('settings-button');
    const backdrop = DOMUtils.getElement('settings-backdrop');
    if (!menu || !button) {
      return;
    }

    const isOpen = menu.classList.toggle('open');
    backdrop?.classList.toggle('open', isOpen);
    button.setAttribute('aria-expanded', String(isOpen));
  },

  closeMenu() {
    const menu = DOMUtils.getElement('settings-menu');
    const button = DOMUtils.getElement('settings-button');
    const backdrop = DOMUtils.getElement('settings-backdrop');

    menu?.classList.remove('open');
    backdrop?.classList.remove('open');
    button?.setAttribute('aria-expanded', 'false');
  },

  async save(patch) {
    AppState.settings = { ...AppState.settings, ...patch };
    try {
      await window.electronAPI.updateSettings(patch);
    } catch (error) {
      console.error('Ошибка сохранения настроек:', error);
    }
  }
};

window.SettingsUI = SettingsUI;

function formatErrorMessage(error, fallback) {
  const raw = typeof error?.message === 'string' ? error.message.trim() : '';
  const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim();
  return cleaned || fallback;
}

function setFolderStatus(stateClass, iconClass, text) {
  const folderMessage = DOMUtils.getElement('folder-message');
  if (!folderMessage) {
    return;
  }

  folderMessage.className = `folder-message ${stateClass}`;
  folderMessage.innerHTML = `<i class="${iconClass}"></i><p></p>`;
  const p = folderMessage.querySelector('p');
  if (p) {
    p.textContent = text;
  }
}

function renderDirectoryState(directoryPath, inspection, source = null) {
  AppState.directory = directoryPath || null;
  AppState.inspection = inspection || null;

  const pathEl = DOMUtils.getElement('directory-path');
  if (pathEl) {
    pathEl.textContent = directoryPath || '-';
    pathEl.title = directoryPath || '';
  }

  if (!directoryPath || !inspection || !inspection.exists) {
    setFolderStatus('state-warn', 'fa-solid fa-triangle-exclamation', 'Выберите папку с игрой');
    DOMUtils.setButtonState(true, 'Установить');
    return;
  }

  if (!inspection.isAscii) {
    setFolderStatus(
      'state-error',
      'fa-solid fa-circle-exclamation',
      'Путь содержит кириллицу — укажите путь на латинице'
    );
    DOMUtils.setButtonState(false, inspection.isInstalled ? 'Обновить' : 'Установить');
    return;
  }

  const buttonLabel = inspection.isInstalled ? 'Обновить' : 'Установить';
  DOMUtils.setButtonState(AppState.isInstalling, buttonLabel);

  if (source === 'auto') {
    setFolderStatus('state-ok', 'fa-solid fa-circle-check', 'Директория найдена автоматически');
  } else if (!inspection.looksLikeGameDir) {
    setFolderStatus(
      'state-warn',
      'fa-solid fa-triangle-exclamation',
      'Папка выбрана (не найдены файлы GTA SA)'
    );
  } else if (!inspection.hasMoonLoader) {
    setFolderStatus(
      'state-warn',
      'fa-solid fa-triangle-exclamation',
      'Готово к установке (MoonLoader.asi не найден)'
    );
  } else {
    setFolderStatus('state-ok', 'fa-solid fa-circle-check', 'Готово к установке');
  }
}

function hideSplashSmoothly(startedAt) {
  const elapsed = Date.now() - startedAt;
  const remaining = Math.max(0, 900 - elapsed);

  setTimeout(() => {
    const splash = DOMUtils.getElement('splash-overlay');
    if (splash) {
      splash.classList.add('fade-out');
      setTimeout(() => {
        splash.remove();
      }, 420);
    }

    const person = DOMUtils.getElement('arizona-person');
    if (person) {
      person.classList.remove('none');
      person.classList.add('animateStart');
    }
  }, remaining);
}

async function performInstall() {
  if (AppState.isInstalling || !AppState.directory) {
    return;
  }

  AppState.isInstalling = true;
  DOMUtils.setButtonState(
    true,
    '<i class="fa-solid fa-circle-notch fa-spin"></i><span data-install-progress>Установка (0%)</span>'
  );

  try {
    const result = await window.electronAPI.installTools(AppState.directory);
    const updatedInspection = await window.electronAPI.inspectDirectory(AppState.directory);
    AppState.isInstalling = false;
    renderDirectoryState(AppState.directory, updatedInspection, 'manual');

    const verb = result.action === 'updated' ? 'обновлён' : 'установлен';
    const warnings = [];
    if (!result.hasMoonLoader) {
      warnings.push('• Не найден MoonLoader.asi в корне игры');
    }
    if (result.missingDeps?.length) {
      warnings.push(`• Не найдены библиотеки MoonLoader: ${result.missingDeps.join(', ')}`);
    }

    const buttons = [
      {
        text: 'Открыть папку',
        secondary: true,
        iconClass: 'fa-regular fa-folder-open',
        onClick: () => window.electronAPI.openMoonloaderFolder(AppState.directory)
      },
      {
        text: warnings.length ? 'Понятно' : 'Отлично',
        secondary: false
      }
    ];

    if (warnings.length === 0) {
      DialogManager.showDialog(
        'Успешно!',
        `Event Tools успешно ${verb} в:\n${result.targetPath}`,
        'fa-solid fa-circle-check',
        buttons
      );
    } else {
      DialogManager.showDialog(
        'Установлено с предупреждением',
        `Скрипт ${verb} в:\n${result.targetPath}\n\nДля запуска в игре проверьте:\n${warnings.join('\n')}`,
        'fa-solid fa-triangle-exclamation',
        buttons
      );
    }
  } catch (error) {
    AppState.isInstalling = false;
    renderDirectoryState(AppState.directory, AppState.inspection, 'manual');
    DialogManager.showDialog(
      'Ошибка установки',
      formatErrorMessage(error, 'Не удалось установить Event Tools'),
      'fa-solid fa-circle-exclamation'
    );
  }
}

window.selectDirectory = async () => {
  if (AppState.isInstalling) {
    return;
  }

  try {
    const selection = await window.electronAPI.selectDirectory();
    if (!selection.canceled && selection.path) {
      renderDirectoryState(selection.path, selection.inspection, 'manual');
    }
  } catch (error) {
    DialogManager.showDialog(
      'Ошибка',
      formatErrorMessage(error, 'Не удалось выбрать папку'),
      'fa-solid fa-circle-exclamation'
    );
  }
};

window.installTools = async () => {
  if (AppState.isInstalling) {
    return;
  }

  if (!AppState.directory || !AppState.inspection?.exists) {
    DialogManager.showDialog(
      'Папка не выбрана',
      'Укажите корректную корневую папку игры Arizona RP перед установкой.',
      'fa-solid fa-triangle-exclamation'
    );
    return;
  }

  if (!AppState.inspection.isAscii) {
    DialogManager.showDialog(
      'Недопустимый путь',
      'Путь к игре содержит кириллицу или недопустимые символы. MoonLoader некорректно работает с такими путями — выберите папку с латинским путём (например, C:\\Arizona).',
      'fa-solid fa-circle-exclamation'
    );
    return;
  }

  if (!AppState.inspection.looksLikeGameDir) {
    DialogManager.showDialog(
      'Подтвердите папку',
      'В выбранной папке не найдены gta_sa.exe, moonloader или arizona.\nУстановить Event Tools в moonloader\\eventtools.luac внутри этой папки?',
      'fa-solid fa-circle-question',
      [
        { text: 'Установить', secondary: false, onClick: performInstall },
        { text: 'Отмена', secondary: true }
      ]
    );
    return;
  }

  await performInstall();
};

window.toggleSettingsMenu = () => SettingsUI.toggleMenu();
window.closeSettingsMenu = () => SettingsUI.closeMenu();
window.setSoundSetting = isEnabled => AudioManager.setMute(!isEnabled);
window.openLogsFolder = async () => {
  try {
    await window.electronAPI.openLogsFolder();
    SettingsUI.closeMenu();
  } catch (error) {
    DialogManager.showDialog(
      'Ошибка',
      formatErrorMessage(error, 'Не удалось открыть папку логов'),
      'fa-solid fa-circle-exclamation'
    );
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  const startedAt = Date.now();

  DOMUtils.getElement('folder-selector')?.addEventListener('click', window.selectDirectory);
  DOMUtils.getElement('install-button')?.addEventListener('click', window.installTools);
  DOMUtils.getElement('settings-backdrop')?.addEventListener('click', window.closeSettingsMenu);
  DOMUtils.getElement('settings-button')?.addEventListener('click', window.toggleSettingsMenu);
  DOMUtils.getElement('sound-on-button')?.addEventListener('click', () => window.setSoundSetting(true));
  DOMUtils.getElement('sound-off-button')?.addEventListener('click', () => window.setSoundSetting(false));
  DOMUtils.getElement('open-logs-button')?.addEventListener('click', window.openLogsFolder);
  DOMUtils.getElement('minimize-button')?.addEventListener('click', () => window.electronAPI.minimizeWindow());
  DOMUtils.getElement('close-button')?.addEventListener('click', () => window.electronAPI.closeWindow());

  document
    .querySelectorAll('.folder-selector, .control-button, button.main, .settings-sound-option, .settings-logs-button')
    .forEach(el => {
      el.addEventListener('mouseover', () => AudioManager.play('hover', 0.18));
      el.addEventListener('click', () => AudioManager.play('click', 0.28));
    });

  try {
    if (window.electronAPI?.onInstallProgress) {
      window.electronAPI.onInstallProgress(({ progress }) => {
        const label = document.querySelector('[data-install-progress]');
        if (label) {
          label.textContent = `Установка (${Math.round(progress)}%)`;
        }
      });
    }

    const initData = await window.electronAPI.init();
    AppState.settings = initData.settings || { soundEnabled: true };
    AudioManager.setMute(!AppState.settings.soundEnabled, false);

    if (initData.detectedDirectory) {
      renderDirectoryState(initData.detectedDirectory, initData.inspection, 'auto');
    } else {
      renderDirectoryState(null, null, null);
    }
  } catch (error) {
    console.error('Initialization error:', error);
    renderDirectoryState(null, null, null);
  } finally {
    hideSplashSmoothly(startedAt);
  }
});

document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.settings-control')) {
    SettingsUI.closeMenu();
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (!DialogManager.closeActiveDialog()) {
      SettingsUI.closeMenu();
    }
  }
});
