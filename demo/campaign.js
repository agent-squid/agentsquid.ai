import './library.js';

const command = document.querySelector('.command code');
const status = document.querySelector('#status');
document.querySelector('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(command.textContent);
    status.textContent = 'Copied. Paste into your terminal to install.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(command);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = 'Command selected. Copy it into your terminal.';
  }
};
