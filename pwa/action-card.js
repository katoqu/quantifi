const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

const renderAttributes = (attributes = {}) => Object.entries(attributes)
  .filter(([, value]) => value !== undefined && value !== null && value !== false)
  .map(([key, value]) => value === true ? key : `${key}="${escapeHtml(value)}"`)
  .join(' ');

/**
 * Renders a harmonized action card with consistent structure:
 * header (title group + meta/actions) → content → actions (bottom).
 *
 * @param {object} options
 * @param {string} [options.badge] - Badge text (e.g. category name)
 * @param {string} [options.badgeVariant] - Badge CSS modifier (e.g. 'nutrition', 'archived')
 * @param {string} options.title - Card title text
 * @param {object} [options.titleAction] - Makes title a clickable button
 * @param {object} [options.titleAction.attributes] - HTML attributes for the button
 * @param {boolean} [options.titleAction.disabled] - Whether the action is disabled
 * @param {boolean} [options.titleAction.chevron] - Show chevron affordance (default: true)
 * @param {string} [options.subtitle] - Secondary text below title
 * @param {object} [options.meta] - Right-aligned meta in header
 * @param {string} [options.meta.value] - Primary meta value
 * @param {string} [options.meta.secondary] - Secondary meta text
 * @param {string} [options.meta.date] - Date text
 * @param {string} [options.actions] - HTML string for action buttons
 * @param {'inline'|'bottom'} [options.actionsPosition='bottom'] - Where actions appear
 * @param {string} [options.content] - HTML string for flexible content area
 * @param {string[]} [options.modifiers] - Extra CSS classes for the card
 * @param {object} [options.attributes] - HTML attributes for the card element
 * @param {string} [options.tag='article'] - HTML tag for the card element
 */
export function renderActionCard({
  badge,
  badgeVariant,
  title,
  titleAction,
  subtitle,
  meta,
  actions,
  actionsPosition = 'bottom',
  content,
  modifiers = [],
  attributes = {},
  tag = 'article',
}) {
  const classes = ['action-card', ...modifiers].filter(Boolean).join(' ');
  const attrStr = renderAttributes(attributes);
  const hasInlineActions = actions && actionsPosition === 'inline';
  const hasBottomActions = actions && actionsPosition === 'bottom';

  const badgeHtml = badge
    ? `<span class="action-card-badge${badgeVariant ? ` action-card-badge--${badgeVariant}` : ''}">${escapeHtml(badge)}</span>`
    : '';

  const titleHtml = titleAction
    ? `<button type="button" class="action-card-title-button" ${renderAttributes(titleAction.attributes)}${titleAction.disabled ? ' disabled' : ''}>`
      + `<span class="title-button-text">${escapeHtml(title)}</span>`
      + (titleAction.chevron !== false ? '<span class="title-button-chevron" aria-hidden="true">›</span>' : '')
      + '</button>'
    : `<span class="action-card-title">${escapeHtml(title)}</span>`;

  const subtitleHtml = subtitle
    ? `<p class="action-card-subtitle">${escapeHtml(subtitle)}</p>`
    : '';

  const metaHtml = meta
    ? `<div class="action-card-meta">`
      + (meta.value ? `<span class="action-card-meta-value">${escapeHtml(meta.value)}</span>` : '')
      + (meta.secondary ? `<span class="action-card-meta-secondary">${escapeHtml(meta.secondary)}</span>` : '')
      + (meta.date ? `<span class="action-card-meta-date">${escapeHtml(meta.date)}</span>` : '')
      + '</div>'
    : '';

  const headerRightHtml = hasInlineActions
    ? `<div class="action-card-actions">${actions}</div>`
    : metaHtml;

  const headerClasses = ['action-card-header', hasInlineActions ? 'action-card-header--inline-actions' : '']
    .filter(Boolean)
    .join(' ');

  return `<${tag} class="${classes}"${attrStr ? ` ${attrStr}` : ''}>
  <div class="${headerClasses}">
    <div class="action-card-title-group">
      ${badgeHtml}
      ${titleHtml}
      ${subtitleHtml}
    </div>
    ${headerRightHtml}
  </div>
  ${content ? `<div class="action-card-content">${content}</div>` : ''}
  ${hasBottomActions ? `<div class="action-card-actions">${actions}</div>` : ''}
</${tag}>`;
}
