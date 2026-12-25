// Builds src/icons.data.ts from the chosen icons of two open icon sets, so the
// app carries only these and works offline. Run after changing the lists:
//   node packages/viewer/scripts/build-icons.mjs
// Generic icons: Tabler Icons (MIT, https://tabler.io/icons), outline style.
// Technology logos: Devicon (MIT, https://devicon.dev); the marks stay their owners'.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const tabler = join(dirname(require.resolve('@tabler/icons/package.json')), 'icons', 'outline');
const devicon = join(dirname(require.resolve('devicon/package.json')), 'icons');

/** draw.io's Clipart and Signs groups, D2's Essentials: [file name, label]. Each icon once. */
const ICONS = {
  Essentials: [['user', 'User'], ['users', 'Users'], ['search', 'Search'], ['settings', 'Settings'], ['star', 'Star'], ['flag', 'Flag'], ['info-circle', 'Info'], ['alert-triangle', 'Warning'], ['circle-x', 'Error'], ['circle-check', 'Check'], ['alarm', 'Alarm'], ['bulb', 'Idea'], ['link', 'Link'], ['home', 'Home'], ['bookmark', 'Bookmark'], ['tag', 'Tag'], ['clock', 'Clock'], ['refresh', 'Refresh'], ['trash', 'Delete'], ['pencil', 'Edit']],
  Computer: [['device-laptop', 'Laptop'], ['device-desktop', 'Desktop'], ['server', 'Server'], ['database', 'Database'], ['server-2', 'Storage'], ['cpu', 'CPU'], ['device-sd-card', 'Memory card'], ['keyboard', 'Keyboard'], ['mouse', 'Mouse'], ['printer', 'Printer'], ['terminal-2', 'Terminal'], ['code', 'Code'], ['app-window', 'Application'], ['api', 'API'], ['box', 'Container'], ['bug', 'Bug'], ['device-floppy', 'Save'], ['robot', 'Robot']],
  Networking: [['router', 'Router'], ['switch-horizontal', 'Switch'], ['wall', 'Firewall'], ['wifi', 'Wi-Fi'], ['world', 'Internet'], ['cloud', 'Cloud'], ['cloud-upload', 'Upload'], ['cloud-download', 'Download'], ['network', 'Network'], ['antenna', 'Antenna'], ['satellite', 'Satellite'], ['shield-lock', 'VPN'], ['load-balancer', 'Load balancer'], ['topology-star-3', 'Topology'], ['plug-connected', 'Connection']],
  Telecommunication: [['phone', 'Phone'], ['device-mobile', 'Smartphone'], ['device-tablet', 'Tablet'], ['antenna-bars-5', 'Signal'], ['bluetooth', 'Bluetooth'], ['radio', 'Radio'], ['device-sim', 'SIM card'], ['broadcast', 'Broadcast'], ['access-point', 'Access point'], ['nfc', 'NFC']],
  People: [['user-shield', 'Admin'], ['user-dollar', 'Customer'], ['user-code', 'Developer'], ['headset', 'Support'], ['users-group', 'Team'], ['user-check', 'Approved user'], ['user-question', 'Guest'], ['man', 'Man'], ['woman', 'Woman'], ['mood-happy', 'Happy']],
  'Files and data': [['file', 'File'], ['folder', 'Folder'], ['archive', 'Archive'], ['file-text', 'Document'], ['file-spreadsheet', 'Spreadsheet'], ['photo', 'Image'], ['movie', 'Video'], ['file-type-pdf', 'PDF'], ['chart-bar', 'Bar chart'], ['chart-pie', 'Pie chart'], ['chart-line', 'Line chart'], ['report-analytics', 'Report'], ['table', 'Table'], ['files', 'Files'], ['file-zip', 'Zip file'], ['clipboard-list', 'Checklist']],
  Communication: [['mail', 'Email'], ['message', 'Message'], ['messages', 'Chat'], ['bell', 'Notification'], ['calendar', 'Calendar'], ['inbox', 'Inbox'], ['send', 'Send'], ['speakerphone', 'Announcement'], ['video', 'Video call'], ['rss', 'Feed']],
  Security: [['lock', 'Lock'], ['lock-open', 'Unlock'], ['key', 'Key'], ['shield', 'Shield'], ['fingerprint', 'Fingerprint'], ['eye', 'View'], ['certificate', 'Certificate'], ['password', 'Password'], ['id-badge-2', 'ID badge'], ['shield-check', 'Verified']],
  Finance: [['cash', 'Money'], ['credit-card', 'Credit card'], ['wallet', 'Wallet'], ['shopping-cart', 'Cart'], ['receipt', 'Receipt'], ['building-bank', 'Bank'], ['coin', 'Coin'], ['file-invoice', 'Invoice'], ['moneybag', 'Money bag'], ['trending-up', 'Growth'], ['basket', 'Basket'], ['discount', 'Discount']],
  'Tech and IoT': [['cpu-2', 'Chip'], ['battery-2', 'Battery'], ['plug', 'Plug'], ['power', 'Power'], ['temperature', 'Thermometer'], ['droplet', 'Water drop'], ['gauge', 'Gauge'], ['engine', 'Motor'], ['lamp', 'Lamp'], ['solar-panel', 'Solar panel'], ['bolt', 'Electricity'], ['camera', 'Camera'], ['microphone', 'Microphone'], ['device-speaker', 'Speaker'], ['wave-sine', 'Signal wave'], ['circuit-resistor', 'Resistor']],
  'Transport and places': [['car', 'Car'], ['truck', 'Truck'], ['plane', 'Plane'], ['ship', 'Ship'], ['train', 'Train'], ['bike', 'Bike'], ['building', 'Building'], ['building-factory-2', 'Factory'], ['building-warehouse', 'Warehouse'], ['building-store', 'Store'], ['map-pin', 'Location'], ['map', 'Map'], ['building-hospital', 'Hospital'], ['school', 'School']],
  'Science and health': [['flask', 'Flask'], ['atom', 'Atom'], ['heart', 'Heart'], ['first-aid-kit', 'First aid'], ['microscope', 'Microscope'], ['dna', 'DNA'], ['pill', 'Medicine'], ['stethoscope', 'Stethoscope'], ['heartbeat', 'Heartbeat'], ['brain', 'Brain']],
  Nature: [['sun', 'Sun'], ['cloud-rain', 'Rain'], ['leaf', 'Leaf'], ['tree', 'Tree'], ['ripple', 'Water'], ['flame', 'Fire'], ['snowflake', 'Snow'], ['wind', 'Wind'], ['moon', 'Moon'], ['plant', 'Plant'], ['mountain', 'Mountain'], ['paw', 'Animal']],
};

/** Well-known platforms and tools only: [Devicon folder, label]. */
const TECHNOLOGIES = {
  Cloud: [['amazonwebservices', 'AWS'], ['azure', 'Microsoft Azure'], ['googlecloud', 'Google Cloud'], ['cloudflare', 'Cloudflare']],
  'Operating systems': [['linux', 'Linux'], ['windows11', 'Windows'], ['apple', 'Apple'], ['android', 'Android'], ['ubuntu', 'Ubuntu']],
  'Code hosting': [['git', 'Git'], ['github', 'GitHub'], ['gitlab', 'GitLab']],
  DevOps: [['docker', 'Docker'], ['kubernetes', 'Kubernetes'], ['terraform', 'Terraform'], ['jenkins', 'Jenkins'], ['nginx', 'Nginx']],
  Databases: [['postgresql', 'PostgreSQL'], ['mysql', 'MySQL'], ['mongodb', 'MongoDB'], ['redis', 'Redis']],
  Messaging: [['apachekafka', 'Kafka'], ['rabbitmq', 'RabbitMQ']],
  Monitoring: [['prometheus', 'Prometheus'], ['grafana', 'Grafana']],
  Hardware: [['raspberrypi', 'Raspberry Pi'], ['arduino', 'Arduino']],
};

const missing = [];
const seen = new Set();
const clean = (svg) => svg.replace(/<\?xml[^>]*>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').replace(/> </g, '><').trim();

/** A Tabler icon's drawing: its paths without the invisible frame. */
function tablerBody(name) {
  const file = join(tabler, `${name}.svg`);
  if (!existsSync(file)) {
    // A filled variant (`bulb-filled`) lives in the filled set.
    const filled = join(tabler, '..', 'filled', `${name.replace(/-filled$/, '')}.svg`);
    if (name.endsWith('-filled') && existsSync(filled)) return { body: clean(readFileSync(filled, 'utf8')).replace(/^<svg[^>]*>|<\/svg>$/g, ''), filled: true };
    missing.push(`tabler:${name}`);
    return undefined;
  }
  const svg = clean(readFileSync(file, 'utf8'));
  return { body: svg.replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/<path stroke="none" d="M0 0h24v24H0z" fill="none" ?\/>/, '') };
}

/** A Devicon logo, in colour; the plain variant when the coloured one is heavy (Linux's is 190 kB). */
function deviconSvg(name) {
  for (const v of ['original', 'plain']) {
    const file = join(devicon, name, `${name}-${v}.svg`);
    if (existsSync(file)) {
      const svg = clean(readFileSync(file, 'utf8'));
      if (svg.length < 25000) return svg;
    }
  }
  missing.push(`devicon:${name}`);
  return undefined;
}

const icons = {};
const groups = { Icons: [], Technologies: [] };
for (const [group, list] of Object.entries(ICONS)) {
  const names = [];
  for (const [file, label] of list) {
    if (seen.has(`tabler:${file}`)) throw new Error(`tabler:${file} is listed twice`);
    seen.add(`tabler:${file}`);
    const b = tablerBody(file);
    if (!b) continue;
    const id = file.replace(/-filled$/, '');
    icons[id] = { label, body: b.body, ...(b.filled ? { filled: true } : {}) };
    names.push(id);
  }
  groups.Icons.push({ name: group, icons: names });
}
for (const [group, list] of Object.entries(TECHNOLOGIES)) {
  const names = [];
  for (const [folder, label] of list) {
    const svg = deviconSvg(folder);
    if (!svg) continue;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (icons[id]) throw new Error(`${id} is listed twice`);
    icons[id] = { label, svg };
    names.push(id);
  }
  groups.Technologies.push({ name: group, icons: names });
}
if (missing.length) {
  console.error(`not found: ${missing.join(', ')}`);
  process.exit(1);
}

const out = `// Generated by scripts/build-icons.mjs: do not edit by hand.
// Generic icons: Tabler Icons, MIT licence, (c) Paweł Kuna (https://tabler.io/icons).
// Technology logos: Devicon, MIT licence (https://devicon.dev); each mark belongs to its owner.

export interface IconDef {
  label: string;
  /** A Tabler icon: its drawing on a 24 x 24 grid, stroked (or filled) with currentColor. */
  body?: string;
  filled?: true;
  /** A technology logo: a whole SVG document, in its own colours. */
  svg?: string;
}

export const ICONS: Record<string, IconDef> = ${JSON.stringify(icons, null, 0).replace(/},"/g, '},\n  "')};

export const ICON_GROUPS: Record<'Icons' | 'Technologies', { name: string; icons: string[] }[]> = ${JSON.stringify(groups, null, 2)};
`;
writeFileSync(join(here, '..', 'src', 'icons.data.ts'), out);
// The checker, a layer below, knows the names.
writeFileSync(
  join(here, '..', '..', 'core', 'src', 'icon-names.ts'),
  `// Generated by packages/viewer/scripts/build-icons.mjs: do not edit by hand.
/** The built-in icons' names. Their drawings are the viewer's (icons.data.ts); the checker needs only the names. */
export const ICON_NAMES: readonly string[] = [
${Object.keys(icons).map((n) => `  '${n}',\n`).join('')}];
`,
);
console.log(`${Object.keys(icons).length} icons, ${Math.round(out.length / 1024)} kB`);
