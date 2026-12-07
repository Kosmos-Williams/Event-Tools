const DOMUtils = {
  getElement(id) {
    return document.getElementById(id);
  },

  setText(id, text) {
    const element = this.getElement(id);
    if (element) {
      element.textContent = text;
    }
  },

  setHTML(id, html) {
    const element = this.getElement(id);
    if (element) {
      element.innerHTML = html;
    }
  },

  setButtonState(disabled, html) {
    const button = this.getElement('install-button');
    if (button) {
      button.disabled = disabled;
      button.innerHTML = html;
    }
  }
};

window.DOMUtils = DOMUtils;
