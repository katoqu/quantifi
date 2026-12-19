const escapeAttribute = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

export function renderButton({
  label,
  variant = 'secondary',
  type = 'button',
  className = '',
  attributes = {},
  labelHtml = false,
  disabled = false,
}) {
  const classes = [variant, className].filter(Boolean).join(' ');
  const attributeHtml = Object.entries(attributes).flatMap(([name, value]) => {
    if (value === undefined || value === null || value === false) return [];
    if (value === true) return [escapeAttribute(name)];
    return [`${escapeAttribute(name)}="${escapeAttribute(value)}"`];
  }).join(' ');
  const disabledHtml = disabled ? ' disabled' : '';
  const content = labelHtml ? label : escapeAttribute(label);
  return `<button type="${escapeAttribute(type)}" class="${escapeAttribute(classes)}"${attributeHtml ? ` ${attributeHtml}` : ''}${disabledHtml}>${content}</button>`;
}

export function renderActionButtons({ primary, secondary, className = 'workout-exercise-actions' }) {
  return `<div class="${escapeAttribute(className)}">
    ${primary ? renderButton(primary) : ''}
    ${secondary ? renderButton(secondary) : ''}
  </div>`;
}

export function renderIconButton({ icon, ariaLabel, variant = 'secondary', className = '', attributes = {}, disabled = false }) {
  return renderButton({
    label: icon,
    variant,
    className,
    disabled,
    attributes: {
      'aria-label': ariaLabel,
      ...attributes,
    },
  });
}

export function renderBackButton(attributes = {}) {
  return renderButton({
    label: '← Back',
    variant: 'secondary',
    className: 'back-button',
    attributes: typeof attributes === 'string'
      ? Object.fromEntries(attributes.split(/\s+/).filter(Boolean).map((attribute) => {
          const [name, value] = attribute.split('=');
          return [name, value ? value.replace(/^"|"$/g, '') : true];
        }))
      : attributes,
  });
}

export function mountBackButtons(root = document) {
  root.querySelectorAll('[data-back-button]').forEach((placeholder) => {
    const attributes = {};
    [...placeholder.attributes].forEach((attribute) => {
      if (attribute.name !== 'data-back-button') attributes[attribute.name] = attribute.value;
    });
    placeholder.outerHTML = renderBackButton(attributes);
  });
}

export function setBackButtonText(button) {
  if (button) button.textContent = '← Back';
}
