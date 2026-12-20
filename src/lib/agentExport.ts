import type { HardwareItem, StorageLocation } from '../types/inventory';
import { LOCATION_TYPE_LABELS, STATUS_LABELS, getCategoryLabel } from '../types/inventory';

export type AgentTarget = 'hermes' | 'radako' | 'json' | 'csv';

export interface ExportOptions {
  includeInstalled: boolean;
  includeStored: boolean;
  includeOtherStatuses: boolean;
  includeLocations: boolean;
  focusPrompt: string;
}

export function buildAgentContext(
  target: AgentTarget,
  items: HardwareItem[],
  locations: StorageLocation[],
  options: ExportOptions
): { filename: string; mimeType: string; content: string } {
  const filteredItems = items.filter((item) => {
    if (item.status === 'installed') return options.includeInstalled;
    if (item.status === 'stored' || item.status === 'loose') return options.includeStored;
    return options.includeOtherStatuses;
  });

  const locMap = new Map(locations.map((l) => [l.id, l]));

  if (target === 'json') {
    const payload = {
      schema: 'racktag-hardware-inventory/v1',
      exportedAt: new Date().toISOString(),
      summary: {
        totalHardwareItems: filteredItems.length,
        totalUnits: filteredItems.reduce((sum, i) => sum + i.quantity, 0),
        totalLocations: locations.length,
      },
      locations: options.includeLocations
        ? locations.map((loc) => ({
            id: loc.id,
            code: loc.code,
            name: loc.name,
            type: loc.locationType,
            room: loc.room,
            position: loc.position,
            specs: loc.specs,
            description: loc.description,
          }))
        : [],
      hardware: filteredItems.map((item) => {
        const loc = item.locationId ? locMap.get(item.locationId) : undefined;
        return {
          id: item.id,
          assetTag: item.assetTag,
          name: item.name,
          category: item.category,
          manufacturer: item.manufacturer,
          model: item.model,
          quantity: item.quantity,
          status: item.status,
          specs: item.specs,
          ports: item.ports,
          tags: item.tags,
          location: loc
            ? {
                code: loc.code,
                name: loc.name,
                type: loc.locationType,
                room: loc.room,
                position: loc.position,
              }
            : item.locationLabel || 'Unassigned',
          notes: item.notes,
        };
      }),
    };
    return {
      filename: `racktag-inventory-${new Date().toISOString().slice(0, 10)}.json`,
      mimeType: 'application/json',
      content: JSON.stringify(payload, null, 2),
    };
  }

  if (target === 'csv') {
    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const headers = [
      'Asset Tag',
      'Name',
      'Category',
      'Manufacturer',
      'Model',
      'Qty',
      'Status',
      'Location / Machine',
      'Room / Position',
      'Specs',
      'Ports',
      'Tags',
      'Notes',
    ];
    const rows = filteredItems.map((item) => {
      const loc = item.locationId ? locMap.get(item.locationId) : undefined;
      return [
        item.assetTag,
        item.name,
        getCategoryLabel(item.category),
        item.manufacturer,
        item.model,
        item.quantity,
        STATUS_LABELS[item.status] || item.status,
        loc ? `${loc.code} - ${loc.name}` : item.locationLabel || 'Unassigned',
        loc ? [loc.room, loc.position].filter(Boolean).join(' / ') : '',
        item.specs,
        item.ports.join('; '),
        item.tags.join('; '),
        item.notes,
      ]
        .map(escapeCsv)
        .join(',');
    });
    return {
      filename: `racktag-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      mimeType: 'text/csv',
      content: [headers.join(','), ...rows].join('\n'),
    };
  }

  const machines = locations.filter((l) => l.locationType === 'machine');
  const storageBoxes = locations.filter((l) => l.locationType !== 'machine');
  const looseItems = filteredItems.filter((i) => i.status === 'loose');
  const spareItems = filteredItems.filter((i) => i.status === 'stored');
  const installedItems = filteredItems.filter((i) => i.status === 'installed');
  const otherItems = filteredItems.filter(
    (i) => i.status !== 'loose' && i.status !== 'stored' && i.status !== 'installed'
  );

  const formatItemLine = (item: HardwareItem) => {
    const loc = item.locationId ? locMap.get(item.locationId) : undefined;
    const where = loc
      ? `${loc.code} (${loc.name}${loc.room ? ` · ${loc.room}` : ''}${loc.position ? ` · ${loc.position}` : ''})`
      : item.locationLabel || 'Unassigned';
    const parts = [
      `- **[${item.assetTag}] ${item.name}** (x${item.quantity}, ${getCategoryLabel(item.category)}, ${STATUS_LABELS[item.status]})`,
      item.manufacturer || item.model
        ? `  - Model: ${[item.manufacturer, item.model].filter(Boolean).join(' ')}`
        : '',
      item.specs ? `  - Specs: ${item.specs}` : '',
      item.ports.length ? `  - Ports/Interfaces: ${item.ports.join(', ')}` : '',
      `  - Location: ${where}`,
      item.notes ? `  - Notes: ${item.notes}` : '',
    ];
    return parts.filter(Boolean).join('\n');
  };

  const agentHeader =
    target === 'hermes'
      ? `# Hermes Hardware & Homelab Inventory Context\n\n> Shared from RackTag. Use this live inventory manifest to recommend homelab architectures, Unraid/Proxmox workloads, self-hosted services, PCIe/hardware upgrades, and creative projects using what I already own.`
      : `# Radako Hardware Manifest & Build Context\n\n> Exported from RackTag. Analyze the owned components, installed machines, and spare parts below to propose actionable builds, hardware pairings, automation pipelines, and compatibility upgrades.`;

  const goalBlock = options.focusPrompt.trim()
    ? `\n## Request / Goal\n${options.focusPrompt.trim()}\n`
    : `\n## Request / Goal\nSuggest practical projects, homelab services, VM/container architectures, and hardware pairings I can build right now with my spare parts and existing Unraid / Proxmox infrastructure.\n`;

  const machinesSection = machines.length
    ? `\n## Active Machines & Cluster Nodes (${machines.length})\n` +
      machines
        .map((m) => {
          const hosted = filteredItems.filter((i) => i.locationId === m.id);
          return [
            `### [${m.code}] ${m.name}`,
            `- Type: ${LOCATION_TYPE_LABELS[m.locationType]}${m.room ? ` · Room: ${m.room}` : ''}${m.position ? ` · Position: ${m.position}` : ''}`,
            m.specs ? `- Base Specs: ${m.specs}` : '',
            m.description ? `- Role: ${m.description}` : '',
            hosted.length
              ? `- Installed Components (${hosted.length}):\n${hosted.map((h) => `  - [${h.assetTag}] ${h.name} (x${h.quantity})${h.specs ? ` — ${h.specs}` : ''}`).join('\n')}`
              : '- Installed Components: None logged yet',
          ]
            .filter(Boolean)
            .join('\n');
        })
        .join('\n\n')
    : '';

  const boxesSection =
    options.includeLocations && storageBoxes.length
      ? `\n## Storage Boxes & Shelves (${storageBoxes.length})\n` +
        storageBoxes
          .map(
            (b) =>
              `- **[${b.code}] ${b.name}** (${LOCATION_TYPE_LABELS[b.locationType]}) — ${[b.room, b.position].filter(Boolean).join(' · ') || 'No room set'}${b.description ? ` — ${b.description}` : ''}`
          )
          .join('\n')
      : '';

  const looseSection = looseItems.length
    ? `\n## Loose / On Desk Hardware (${looseItems.length})\n` +
      looseItems.map(formatItemLine).join('\n')
    : '';

  const spareSection = spareItems.length
    ? `\n## Spare / Stored Hardware (${spareItems.length})\n` +
      spareItems.map(formatItemLine).join('\n')
    : '';

  const installedSection = installedItems.length
    ? `\n## Installed Hardware Items (${installedItems.length})\n` +
      installedItems.map(formatItemLine).join('\n')
    : '';

  const otherSection = otherItems.length
    ? `\n## Other Tracked Items (${otherItems.length})\n` +
      otherItems.map(formatItemLine).join('\n')
    : '';

  const content = [
    agentHeader,
    goalBlock,
    machinesSection,
    boxesSection,
    looseSection,
    spareSection,
    installedSection,
    otherSection,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    filename: `racktag-${target}-context-${new Date().toISOString().slice(0, 10)}.md`,
    mimeType: 'text/markdown',
    content,
  };
}
