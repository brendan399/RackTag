import JSZip from 'jszip';
import type { HardwareItem, StorageLocation } from '../types/inventory';
import {
  LOCATION_TYPE_LABELS,
  STATUS_LABELS,
  getCategoryLabel,
} from '../types/inventory';
import { resolveEffectiveQrPayload } from './qr';
import type { ExportOptions } from './agentExport';

function sanitizeFileStem(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|#^[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

function yamlStr(val: string | undefined): string {
  const s = (val ?? '').replace(/\r?\n/g, ' ').trim();
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function filterItems(items: HardwareItem[], options: ExportOptions): HardwareItem[] {
  return items.filter((item) => {
    if (item.status === 'installed') return options.includeInstalled;
    if (item.status === 'stored' || item.status === 'loose') return options.includeStored;
    return options.includeOtherStatuses;
  });
}

function assignUniqueNoteNames(
  entries: Array<{ id: string; code: string; name: string }>
): Map<string, string> {
  const used = new Map<string, number>();
  const map = new Map<string, string>();
  for (const entry of entries) {
    const base =
      sanitizeFileStem(`${entry.code} - ${entry.name}`) ||
      sanitizeFileStem(entry.code) ||
      entry.id;
    const key = base.toLowerCase();
    const count = (used.get(key) ?? 0) + 1;
    used.set(key, count);
    const stem = count === 1 ? base : `${base} (${count})`;
    map.set(entry.id, stem);
  }
  return map;
}

function buildVaultFiles(
  items: HardwareItem[],
  locations: StorageLocation[],
  options: ExportOptions
): { indexContent: string; locationFiles: Array<{ path: string; content: string }>; itemFiles: Array<{ path: string; content: string }> } {
  const filteredItems = filterItems(items, options);
  const includedLocations = options.includeLocations ? locations : locations.filter((l) => l.locationType === 'machine');

  const locNames = assignUniqueNoteNames(
    includedLocations.map((l) => ({ id: l.id, code: l.code, name: l.name }))
  );
  const itemNames = assignUniqueNoteNames(
    filteredItems.map((i) => ({ id: i.id, code: i.assetTag, name: i.name }))
  );

  const today = new Date().toISOString().slice(0, 10);
  const locMap = new Map(includedLocations.map((l) => [l.id, l]));

  const machines = includedLocations.filter((l) => l.locationType === 'machine');
  const storageLocs = includedLocations.filter((l) => l.locationType !== 'machine');
  const looseItems = filteredItems.filter((i) => i.status === 'loose');
  const storedItems = filteredItems.filter((i) => i.status === 'stored');
  const installedItems = filteredItems.filter((i) => i.status === 'installed');
  const otherItems = filteredItems.filter(
    (i) => i.status !== 'loose' && i.status !== 'stored' && i.status !== 'installed'
  );

  const locationFiles = includedLocations.map((loc) => {
    const stem = locNames.get(loc.id) ?? loc.code;
    const hosted = filteredItems.filter((i) => i.locationId === loc.id);
    const qrLink = resolveEffectiveQrPayload('loc', loc.id, loc.qrPayload);
    const lines = [
      '---',
      `racktag_type: location`,
      `code: ${yamlStr(loc.code)}`,
      `location_type: ${yamlStr(loc.locationType)}`,
      `room: ${yamlStr(loc.room)}`,
      `position: ${yamlStr(loc.position)}`,
      `specs: ${yamlStr(loc.specs)}`,
      `racktag_url: ${yamlStr(qrLink)}`,
      `updated: ${yamlStr(today)}`,
      `tags:`,
      `  - racktag`,
      `  - racktag/${loc.locationType}`,
      '---',
      '',
      `# ${loc.code} — ${loc.name}`,
      '',
      `- **Type:** ${LOCATION_TYPE_LABELS[loc.locationType]}`,
      loc.room || loc.position
        ? `- **Where:** ${[loc.room, loc.position].filter(Boolean).join(' · ')}`
        : '',
      loc.specs ? `- **Specs:** ${loc.specs}` : '',
      loc.description ? `- **Notes:** ${loc.description}` : '',
      qrLink.startsWith('http') ? `- **RackTag:** [Open in RackTag](${qrLink})` : '',
      '',
      `## Contents (${hosted.length})`,
      '',
      ...(hosted.length > 0
        ? hosted.map((hw) => {
            const hwStem = itemNames.get(hw.id) ?? hw.assetTag;
            return `- [[${hwStem}]] — x${hw.quantity} · ${getCategoryLabel(hw.category)} · ${STATUS_LABELS[hw.status]}`;
          })
        : ['_No hardware items assigned yet._']),
      '',
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

    return {
      path: `RackTag/Locations/${stem}.md`,
      content: lines.join('\n'),
    };
  });

  const itemFiles = filteredItems.map((item) => {
    const stem = itemNames.get(item.id) ?? item.assetTag;
    const loc = item.locationId ? locMap.get(item.locationId) : undefined;
    const locStem = loc ? locNames.get(loc.id) : undefined;
    const qrLink = resolveEffectiveQrPayload('item', item.id, item.qrPayload);
    const noteTags = Array.from(
      new Set([
        'racktag',
        'racktag/hardware',
        `status/${item.status}`,
        ...item.tags.map((t) =>
          t
            .toLowerCase()
            .replace(/[^a-z0-9/_-]+/g, '-')
            .replace(/^-+|-+$/g, '')
        ).filter(Boolean),
      ])
    );

    const lines = [
      '---',
      `racktag_type: hardware`,
      `asset_tag: ${yamlStr(item.assetTag)}`,
      `category: ${yamlStr(getCategoryLabel(item.category))}`,
      `status: ${yamlStr(item.status)}`,
      `status_label: ${yamlStr(STATUS_LABELS[item.status])}`,
      `quantity: ${item.quantity}`,
      `manufacturer: ${yamlStr(item.manufacturer)}`,
      `model: ${yamlStr(item.model)}`,
      `serial: ${yamlStr(item.serialNumber)}`,
      `location: ${locStem ? yamlStr(`[[${locStem}]]`) : yamlStr(item.locationLabel || 'Unassigned')}`,
      `specs: ${yamlStr(item.specs)}`,
      `racktag_url: ${yamlStr(qrLink)}`,
      `updated: ${yamlStr(today)}`,
      `tags:`,
      ...noteTags.map((t) => `  - ${t}`),
      '---',
      '',
      `# ${item.assetTag} — ${item.name}`,
      '',
      `- **Category:** ${getCategoryLabel(item.category)}`,
      `- **Status:** ${STATUS_LABELS[item.status]}`,
      `- **Quantity:** ${item.quantity}`,
      `- **Location:** ${locStem ? `[[${locStem}]]` : item.locationLabel || 'Unassigned'}`,
      item.manufacturer || item.model
        ? `- **Model:** ${[item.manufacturer, item.model].filter(Boolean).join(' ')}`
        : '',
      item.serialNumber ? `- **Serial:** \`${item.serialNumber}\`` : '',
      item.specs ? `- **Specs:** ${item.specs}` : '',
      item.ports.length ? `- **Ports / Interfaces:** ${item.ports.join(', ')}` : '',
      qrLink.startsWith('http') ? `- **RackTag:** [Open in RackTag](${qrLink})` : '',
      item.notes ? `\n## Notes\n\n${item.notes}` : '',
      item.history && item.history.length > 0
        ? `\n## History\n\n${item.history
            .map((h) => `- ${h.timestamp.slice(0, 10)} — ${h.summary}`)
            .join('\n')}`
        : '',
      '',
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

    return {
      path: `RackTag/Hardware/${stem}.md`,
      content: lines.join('\n'),
    };
  });

  const linkItemList = (list: HardwareItem[]) =>
    list.length > 0
      ? list.map((item) => {
          const hwStem = itemNames.get(item.id) ?? item.assetTag;
          const loc = item.locationId ? locMap.get(item.locationId) : undefined;
          const locStem = loc ? locNames.get(loc.id) : undefined;
          const where = locStem ? `[[${locStem}]]` : item.locationLabel || 'Unassigned';
          return `- [[${hwStem}]] — x${item.quantity} · ${getCategoryLabel(item.category)} · ${where}`;
        })
      : ['_None._'];

  const indexLines = [
    '---',
    `racktag_type: index`,
    `updated: ${yamlStr(today)}`,
    `hardware_count: ${filteredItems.length}`,
    `location_count: ${includedLocations.length}`,
    `tags:`,
    `  - racktag`,
    `  - racktag/index`,
    '---',
    '',
    '# RackTag Hardware Inventory',
    '',
    `Exported ${today} · **${filteredItems.length}** hardware items across **${includedLocations.length}** locations.`,
    '',
    '> Drop the `RackTag/` folder into your Obsidian vault. Every note has YAML properties and `[[wikilinks]]` between hardware and boxes/machines.',
    '',
    '## Machines & Cluster Nodes',
    '',
    ...(machines.length > 0
      ? machines.map((m) => `- [[${locNames.get(m.id) ?? m.code}]]${m.specs ? ` — ${m.specs}` : ''}`)
      : ['_None._']),
    '',
    '## Storage Boxes, Shelves & Desks',
    '',
    ...(storageLocs.length > 0
      ? storageLocs.map(
          (b) =>
            `- [[${locNames.get(b.id) ?? b.code}]] — ${[b.room, b.position].filter(Boolean).join(' · ') || LOCATION_TYPE_LABELS[b.locationType]}`
        )
      : ['_None._']),
    '',
    `## Loose / On Desk (${looseItems.length})`,
    '',
    ...linkItemList(looseItems),
    '',
    `## Spare / In Storage (${storedItems.length})`,
    '',
    ...linkItemList(storedItems),
    '',
    `## Installed (${installedItems.length})`,
    '',
    ...linkItemList(installedItems),
    ...(otherItems.length > 0
      ? ['', `## Other Statuses (${otherItems.length})`, '', ...linkItemList(otherItems)]
      : []),
    '',
    '## Optional Dataview Table',
    '',
    '```dataview',
    'TABLE asset_tag AS "Tag", category AS "Category", status_label AS "Status", quantity AS "Qty", location AS "Location"',
    'FROM "RackTag/Hardware"',
    'SORT asset_tag ASC',
    '```',
    '',
  ];

  return {
    indexContent: indexLines.join('\n'),
    locationFiles,
    itemFiles,
  };
}

export function buildObsidianIndexPreview(
  items: HardwareItem[],
  locations: StorageLocation[],
  options: ExportOptions
): { filename: string; mimeType: string; content: string } {
  const { indexContent } = buildVaultFiles(items, locations, options);
  return {
    filename: `RackTag-_Index-${new Date().toISOString().slice(0, 10)}.md`,
    mimeType: 'text/markdown',
    content: indexContent,
  };
}

export async function downloadObsidianVaultZip(
  items: HardwareItem[],
  locations: StorageLocation[],
  options: ExportOptions
): Promise<void> {
  const { indexContent, locationFiles, itemFiles } = buildVaultFiles(items, locations, options);
  const zip = new JSZip();
  zip.file('RackTag/_Index.md', indexContent);
  for (const f of locationFiles) {
    zip.file(f.path, f.content);
  }
  for (const f of itemFiles) {
    zip.file(f.path, f.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `racktag-obsidian-vault-${new Date().toISOString().slice(0, 10)}.zip`;
  link.click();
  URL.revokeObjectURL(url);
}
