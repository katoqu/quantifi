export function renderBackButton(attributes = '') {
  return `<button type="button" class="back-button secondary" ${attributes}>← Back</button>`;
}

export function mountBackButtons(root = document) {
  root.querySelectorAll('[data-back-button]').forEach((placeholder) => {
    placeholder.outerHTML = renderBackButton(
      [...placeholder.attributes]
        .filter((attribute) => attribute.name !== 'data-back-button')
        .map((attribute) => `${attribute.name}="${attribute.value}"`)
        .join(' ')
    );
  });
}

export function setBackButtonText(button) {
  if (button) button.textContent = '← Back';
}
