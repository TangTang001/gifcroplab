const tools = document.querySelector('.gif-tools');

document.addEventListener('click', event => {
  if (tools.open && !tools.contains(event.target)) tools.open = false;
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || !tools.open) return;
  tools.open = false;
  if (tools.contains(document.activeElement) || document.activeElement === document.body) {
    tools.querySelector('summary').focus();
  }
});
