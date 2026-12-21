import type { AppValue } from '../ports';

type Point = [number, number];

type Primitive =
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      text?: string;
      textColor?: string;
      fontWeight?: number;
    }
  | {
      kind: 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      kind: 'line';
      points: Point[];
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      kind: 'curve';
      from: Point;
      to: Point;
      stroke?: string;
      strokeWidth?: number;
    }
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      fontSize: number;
      fill: string;
      fontWeight?: number;
    }
  | {
      kind: 'image';
      x: number;
      y: number;
      width: number;
      height: number;
      href: string;
    };

const VIEW_WIDTH = 240;
const VIEW_HEIGHT = 140;
const PADDING = 14;

const extractText = (node: unknown): string => {
  if (typeof node === 'string') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join(' ');
  }
  if (node && typeof node === 'object') {
    const record = node as { text?: unknown; children?: unknown };
    const own = typeof record.text === 'string' ? record.text : '';
    const children = record.children ? extractText(record.children) : '';
    return `${own}${own && children ? ' ' : ''}${children}`.replace(/\s+/g, ' ').trim();
  }
  return '';
};

const truncate = (text: string, maxLength: number): string => {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) {
    return singleLine;
  }
  return `${singleLine.slice(0, maxLength - 1)}…`;
};

const getBounds = (primitive: Primitive): [number, number, number, number] => {
  switch (primitive.kind) {
    case 'rect':
    case 'image':
      return [
        primitive.x,
        primitive.y,
        primitive.x + primitive.width,
        primitive.y + primitive.height,
      ];
    case 'ellipse':
      return [
        primitive.cx - primitive.rx,
        primitive.cy - primitive.ry,
        primitive.cx + primitive.rx,
        primitive.cy + primitive.ry,
      ];
    case 'line': {
      const xs = primitive.points.map((point) => point[0]);
      const ys = primitive.points.map((point) => point[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    case 'curve': {
      const xs = [primitive.from[0], primitive.to[0]];
      const ys = [primitive.from[1], primitive.to[1]];
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    case 'text': {
      const width = Math.max(primitive.text.length, 1) * primitive.fontSize * 0.62;
      return [
        primitive.x,
        primitive.y - primitive.fontSize,
        primitive.x + width,
        primitive.y + primitive.fontSize * 0.3,
      ];
    }
  }
};

const toPoint = (value: unknown): Point | null => {
  if (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number') {
    return [value[0], value[1]];
  }
  return null;
};

const normalizePoints = (value: unknown): Point[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(toPoint).filter((point): point is Point => point !== null);
};

type MindNode = {
  text: string;
  children: MindNode[];
};

const MAX_MIND_NODES = 28;

const parseMindNode = (element: Record<string, unknown>): MindNode => {
  const data = element.data as Record<string, unknown> | undefined;
  const topic = data?.topic ?? data;
  const children = Array.isArray(element.children) ? element.children : [];
  return {
    text: extractText(topic) || extractText(data) || extractText(element),
    children: children
      .filter((child): child is Record<string, unknown> => !!child && typeof child === 'object')
      .map(parseMindNode),
  };
};

type PlacedMindNode = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  depth: number;
};

const MIND_ROW_HEIGHT = 26;
const MIND_ROW_GAP = 12;
const MIND_COLUMN_WIDTH = 144;
const MIND_NODE_HEIGHT = 24;

type MindLayoutNode = {
  node: MindNode;
  depth: number;
  children: MindLayoutNode[];
  rows: number;
};

const layoutMind = (root: MindNode, primitives: Primitive[]): void => {
  let nodesLeft = MAX_MIND_NODES;

  const build = (node: MindNode, depth: number): MindLayoutNode | null => {
    if (nodesLeft <= 0) {
      return null;
    }
    nodesLeft -= 1;
    const childLimit = depth === 0 ? 8 : 4;
    const children: MindLayoutNode[] = [];
    for (const child of node.children) {
      if (children.length >= childLimit || nodesLeft <= 0) {
        break;
      }
      const childLayout = build(child, depth + 1);
      if (childLayout) {
        children.push(childLayout);
      }
    }
    const rows = children.length ? children.reduce((total, child) => total + child.rows, 0) : 1;
    return { node, depth, children, rows };
  };

  const rootLayout = build(root, 0);
  if (!rootLayout) {
    return;
  }

  const place = (layout: MindLayoutNode, rowStart: number, parent?: PlacedMindNode): void => {
    const width = Math.min(Math.max(layout.node.text.length * 10 + 20, 48), 120);
    const maxChars = Math.max(4, Math.floor((width - 12) / 9.5));
    const x = layout.depth * MIND_COLUMN_WIDTH;
    const totalHeight = layout.rows * MIND_ROW_HEIGHT + Math.max(layout.rows - 1, 0) * MIND_ROW_GAP;
    const y = rowStart + (totalHeight - MIND_NODE_HEIGHT) / 2;
    const placed: PlacedMindNode = {
      x,
      y,
      width,
      height: MIND_NODE_HEIGHT,
      text: layout.node.text,
      depth: layout.depth,
    };
    if (parent) {
      primitives.push({
        kind: 'curve',
        from: [parent.x + parent.width, parent.y + parent.height / 2],
        to: [x, y + MIND_NODE_HEIGHT / 2],
        stroke: '#aab8ce',
        strokeWidth: 1.5,
      });
    }
    primitives.push({
      kind: 'rect',
      x,
      y,
      width,
      height: MIND_NODE_HEIGHT,
      rx: layout.depth === 0 ? 10 : 7,
      fill: layout.depth === 0 ? '#6698ff' : '#ffffff',
      stroke: layout.depth === 0 ? '#6698ff' : '#cfd8e6',
      strokeWidth: 1.2,
      text: truncate(layout.node.text || ' ', maxChars),
      textColor: layout.depth === 0 ? '#ffffff' : '#334155',
      fontWeight: layout.depth === 0 ? 600 : 500,
    });

    let nextRow = rowStart;
    for (const child of layout.children) {
      place(child, nextRow, placed);
      nextRow += child.rows * (MIND_ROW_HEIGHT + MIND_ROW_GAP);
    }
  };

  place(rootLayout, 0);
};

const addGeometry = (element: Record<string, unknown>, primitives: Primitive[]): void => {
  const points = normalizePoints(element.points);
  const shape = typeof element.shape === 'string' ? element.shape : 'rectangle';
  const text = extractText(element.text);
  let minX = 0;
  let minY = 0;
  let maxX = 120;
  let maxY = 60;

  if (points.length >= 2) {
    minX = Math.min(points[0][0], points[1][0]);
    minY = Math.min(points[0][1], points[1][1]);
    maxX = Math.max(points[0][0], points[1][0]);
    maxY = Math.max(points[0][1], points[1][1]);
  } else if (points.length === 1) {
    minX = points[0][0];
    minY = points[0][1];
    maxX = minX + 140;
    maxY = minY + 48;
  }

  const width = Math.max(maxX - minX, 20);
  const height = Math.max(maxY - minY, 20);
  const fill =
    typeof element.fill === 'string' && element.fill !== 'none' ? element.fill : undefined;
  const stroke = typeof element.strokeColor === 'string' ? element.strokeColor : '#5b6b82';

  if (shape === 'text') {
    const lines = (text || ' ').split('\n').slice(0, 4);
    lines.forEach((line, index) => {
      primitives.push({
        kind: 'text',
        x: minX,
        y: minY + 14 + index * 16,
        text: truncate(line, 26),
        fontSize: 13,
        fill: typeof element.color === 'string' ? element.color : '#334155',
      });
    });
    return;
  }

  if (shape === 'ellipse') {
    primitives.push({
      kind: 'ellipse',
      cx: minX + width / 2,
      cy: minY + height / 2,
      rx: width / 2,
      ry: height / 2,
      fill: fill ?? '#ffffff',
      stroke,
      strokeWidth: 1.5,
    });
  } else {
    primitives.push({
      kind: 'rect',
      x: minX,
      y: minY,
      width,
      height,
      rx: shape === 'roundRectangle' ? Math.min(width, height) * 0.18 : 4,
      fill: fill ?? '#ffffff',
      stroke,
      strokeWidth: 1.5,
      text: shape === 'text' ? undefined : truncate(text, Math.max(4, Math.floor(width / 9))),
      textColor: '#334155',
    });
  }
};

const addElement = (element: Record<string, unknown>, primitives: Primitive[]): void => {
  const type = typeof element.type === 'string' ? element.type : '';
  if (type === 'mind') {
    const root = parseMindNode(element);
    if (root.text || root.children.length > 0) {
      layoutMind({ ...root, text: root.text || '中心主题' }, primitives);
    }
    return;
  }
  if (type === 'geometry') {
    addGeometry(element, primitives);
    return;
  }
  if (type === 'arrow' || type === 'line') {
    const points = normalizePoints(element.points);
    if (points.length >= 2) {
      primitives.push({
        kind: 'line',
        points: points.slice(0, 2),
        stroke: typeof element.strokeColor === 'string' ? element.strokeColor : '#5b6b82',
        strokeWidth: 1.8,
      });
    }
    return;
  }
  if (type.startsWith('freehand')) {
    const points = normalizePoints(element.points);
    if (points.length >= 2) {
      primitives.push({
        kind: 'line',
        points: points.slice(0, 200),
        stroke: typeof element.strokeColor === 'string' ? element.strokeColor : '#334155',
        strokeWidth: typeof element.strokeWidth === 'number' ? element.strokeWidth : 2,
      });
    }
    return;
  }
  if (type === 'image') {
    const points = normalizePoints(element.points);
    const data = element.data as Record<string, unknown> | undefined;
    const href =
      (typeof element.url === 'string' && element.url) ||
      (typeof data?.url === 'string' && data.url) ||
      '';
    const minX = points[0]?.[0] ?? 0;
    const minY = points[0]?.[1] ?? 0;
    const maxX = points[1]?.[0] ?? minX + 120;
    const maxY = points[1]?.[1] ?? minY + 90;
    if (href) {
      primitives.push({
        kind: 'image',
        x: Math.min(minX, maxX),
        y: Math.min(minY, maxY),
        width: Math.max(Math.abs(maxX - minX), 20),
        height: Math.max(Math.abs(maxY - minY), 20),
        href,
      });
    } else {
      primitives.push({
        kind: 'rect',
        x: Math.min(minX, maxX),
        y: Math.min(minY, maxY),
        width: Math.abs(maxX - minX),
        height: Math.abs(maxY - minY),
        fill: '#eef2f8',
        stroke: '#cbd5e1',
        strokeWidth: 1,
      });
    }
    return;
  }
  if (type === 'table') {
    primitives.push({
      kind: 'rect',
      x: 0,
      y: 0,
      width: 160,
      height: 90,
      rx: 4,
      fill: '#ffffff',
      stroke: '#cbd5e1',
      strokeWidth: 1.2,
    });
  }
};

const renderPrimitive = (primitive: Primitive, index: number) => {
  switch (primitive.kind) {
    case 'rect':
      return (
        <g key={index}>
          <rect
            x={primitive.x}
            y={primitive.y}
            width={primitive.width}
            height={primitive.height}
            rx={primitive.rx ?? 0}
            fill={primitive.fill ?? '#ffffff'}
            stroke={primitive.stroke ?? 'none'}
            strokeWidth={primitive.strokeWidth ?? 1}
          />
          {primitive.text ? (
            <text
              x={primitive.x + 8}
              y={primitive.y + primitive.height / 2}
              dominantBaseline="central"
              fill={primitive.textColor ?? '#334155'}
              fontSize={11}
              fontWeight={primitive.fontWeight ?? 500}
            >
              {primitive.text}
            </text>
          ) : null}
        </g>
      );
    case 'ellipse':
      return (
        <ellipse
          key={index}
          cx={primitive.cx}
          cy={primitive.cy}
          rx={primitive.rx}
          ry={primitive.ry}
          fill={primitive.fill ?? '#ffffff'}
          stroke={primitive.stroke ?? 'none'}
          strokeWidth={primitive.strokeWidth ?? 1}
        />
      );
    case 'line':
      return (
        <polyline
          key={index}
          points={primitive.points.map((point) => point.join(',')).join(' ')}
          fill="none"
          stroke={primitive.stroke ?? '#5b6b82'}
          strokeWidth={primitive.strokeWidth ?? 1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'curve': {
      const [sx, sy] = primitive.from;
      const [ex, ey] = primitive.to;
      const midX = sx + (ex - sx) * 0.5;
      return (
        <path
          key={index}
          d={`M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ey}, ${ex} ${ey}`}
          fill="none"
          stroke={primitive.stroke ?? '#aab8ce'}
          strokeWidth={primitive.strokeWidth ?? 1.5}
        />
      );
    }
    case 'text':
      return (
        <text
          key={index}
          x={primitive.x}
          y={primitive.y}
          fill={primitive.fill}
          fontSize={primitive.fontSize}
          fontWeight={primitive.fontWeight ?? 500}
        >
          {primitive.text}
        </text>
      );
    case 'image':
      return (
        <image
          key={index}
          href={primitive.href}
          x={primitive.x}
          y={primitive.y}
          width={primitive.width}
          height={primitive.height}
          preserveAspectRatio="xMidYMid meet"
        />
      );
  }
};

export type DocumentThumbnailProps = {
  value: AppValue;
};

export const DocumentThumbnail = ({ value }: DocumentThumbnailProps) => {
  const elements = Array.isArray(value.children) ? value.children : [];
  const primitives: Primitive[] = [];
  for (const element of elements.slice(0, 40)) {
    if (element && typeof element === 'object') {
      addElement(element as Record<string, unknown>, primitives);
    }
  }

  if (primitives.length === 0) {
    return (
      <div className="cloud-thumb cloud-thumb--empty" aria-hidden="true">
        <div className="cloud-thumb__empty-icon">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2">
            <rect x="2" y="2.6" width="12" height="10.8" rx="1.6" />
            <path d="M5 6.2h6M5 8.6h4" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    );
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const primitive of primitives) {
    const [x1, y1, x2, y2] = getBounds(primitive);
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  }
  const width = Math.max(maxX - minX, 1);
  const height = Math.max(maxY - minY, 1);
  const scale = Math.min((VIEW_WIDTH - PADDING * 2) / width, (VIEW_HEIGHT - PADDING * 2) / height);
  const translateX = (VIEW_WIDTH - width * scale) / 2 - minX * scale;
  const translateY = (VIEW_HEIGHT - height * scale) / 2 - minY * scale;

  return (
    <div className="cloud-thumb" aria-hidden="true">
      <svg
        className="cloud-thumb__svg"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <g transform={`translate(${translateX} ${translateY}) scale(${scale})`}>
          {primitives.map(renderPrimitive)}
        </g>
      </svg>
    </div>
  );
};
