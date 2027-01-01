import { icon } from './icons.js';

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
 * Renders a harmonized action card with consistent structure.
 *
 * Default layout: header (title group + meta/actions) → content → actions (bottom).
 * Recipe layout: title row (icon + title) → split row (subtitle+tags | actions) → content.
 *
 * @param {object} options
 * @param {'default'|'split'} [options.layout='default'] - Card layout variant
 * @param {string} [options.titleIcon] - Icon name for circular badge before title (split layout)
 * @param {string} [options.badge] - Badge text (e.g. category name)
 * @param {string} [options.badgeVariant] - Badge CSS modifier (e.g. 'nutrition', 'archived')
 * @param {string} options.title - Card title text
 * @param {object} [options.titleAction] - Makes title a clickable button
 * @param {object} [options.titleAction.attributes] - HTML attributes for the button
 * @param {boolean} [options.titleAction.disabled] - Whether the action is disabled
 * @param {boolean} [options.titleAction.chevron] - Show chevron affordance (default: true)
 * @param {string} [options.subtitle] - Secondary text below title
 * @param {string[]} [options.details] - Text segments rendered on a second metadata row
 * @param {string} [options.tags] - HTML string for tags (split layout, stacked in left column)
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
  layout = 'default',
  titleIcon,
  badge,
  badgeVariant,
  title,
  titleAction,
  subtitle,
  details = [],
  tags,
  meta,
  actions,
  actionsPosition = 'bottom',
  content,
  modifiers = [],
  attributes = {},
  tag = 'article',
}) {
  const classes = ['action-card', ...modifiers].filter(Boolean);
  if (layout === 'split') classes.push('action-card--split-layout');
  const classStr = classes.join(' ');
  const attrStr = renderAttributes(attributes);
  const hasInlineActions = actions && actionsPosition === 'inline';
  const hasBottomActions = actions && actionsPosition === 'bottom';

  const badgeHtml = badge
    ? `<span class="action-card-badge${badgeVariant ? ` action-card-badge--${badgeVariant}` : ''}">${escapeHtml(badge)}</span>`
    : '';

  const titleIconHtml = titleIcon
    ? `<span class="action-card-title-icon">${icon(titleIcon, 14)}</span>`
    : '';

  const titleHtml = titleAction
    ? `<button type="button" class="action-card-title-button" ${renderAttributes(titleAction.attributes)}${titleAction.disabled ? ' disabled' : ''}>`
      + titleIconHtml
      + `<span class="title-button-text">${escapeHtml(title)}</span>`
      + (titleIcon ? '' : (titleAction.chevron !== false ? '<span class="title-button-chevron" aria-hidden="true">›</span>' : ''))
      + '</button>'
    : titleIcon
      ? `<span class="action-card-title" style="display: flex; align-items: center; gap: 10px;">${titleIconHtml}${escapeHtml(title)}</span>`
      : `<span class="action-card-title">${escapeHtml(title)}</span>`;

  const subtitleHtml = subtitle
    ? `<p class="action-card-subtitle">${escapeHtml(subtitle)}</p>`
    : '';
  const detailsHtml = details.length
    ? `<p class="action-card-details">${details.filter(Boolean).map(escapeHtml).join('<span aria-hidden="true"> · </span>')}</p>`
    : '';

  const metaHtml = meta
    ? `<div class="action-card-meta">`
      + (meta.value ? `<span class="action-card-meta-value">${escapeHtml(meta.value)}</span>` : '')
      + (meta.secondary ? `<span class="action-card-meta-secondary">${escapeHtml(meta.secondary)}</span>` : '')
      + (meta.date ? `<span class="action-card-meta-date">${escapeHtml(meta.date)}</span>` : '')
      + '</div>'
    : '';

  if (layout === 'split') {
    // Split layout: circular icon badge inside the button serves as the affordance (no chevron)
    // titleHtml already includes the icon and omits chevron when titleIcon is set
    const titleWithIcon = titleHtml;

    const servingHtml = subtitle
      ? `<span class="action-card-title-serving">${escapeHtml(subtitle)}</span>`
      : '';
    const inlineActionsHtml = actions && actionsPosition === 'inline'
      ? `<div class="action-card-title-actions"><div class="action-card-actions">${actions}</div></div>`
      : '';
    const titleColumnHtml = `<div class="action-card-title-column">${titleWithIcon}${detailsHtml}${servingHtml}</div>`;
    const titleRowHtml = `<div class="action-card-title-row action-card-title-row--with-details">${titleColumnHtml}${inlineActionsHtml}</div>`;
    const splitLeftHtml = tags
      ? `<div class="action-card-split-left">${tags}</div>`
      : '';
    const splitRightHtml = actions && actionsPosition !== 'inline'
      ? `<div class="action-card-split-right"><div class="action-card-actions">${actions}</div></div>`
      : '';
    const splitRowHtml = (tags || (actions && actionsPosition !== 'inline'))
      ? `<div class="action-card-split-row">${splitLeftHtml}${splitRightHtml}</div>`
      : '';

    return `<${tag} class="${classStr}"${attrStr ? ` ${attrStr}` : ''}>
  <div class="action-card-header">
    ${titleRowHtml}
    ${splitRowHtml}
  </div>
  ${content ? `<div class="action-card-content">${content}</div>` : ''}
</${tag}>`;
  }

  // Default layout
  const headerRightHtml = hasInlineActions
    ? `<div class="action-card-actions">${actions}</div>`
    : metaHtml;

  const headerClasses = ['action-card-header', hasInlineActions ? 'action-card-header--inline-actions' : '']
    .filter(Boolean)
    .join(' ');

  return `<${tag} class="${classStr}"${attrStr ? ` ${attrStr}` : ''}>
  <div class="${headerClasses}">
    <div class="action-card-title-group">
      ${badgeHtml}
      ${titleHtml}
      ${subtitleHtml}
      ${detailsHtml}
    </div>
    ${headerRightHtml}
  </div>
  ${content ? `<div class="action-card-content">${content}</div>` : ''}
  ${hasBottomActions ? `<div class="action-card-actions">${actions}</div>` : ''}
</${tag}>`;
}
