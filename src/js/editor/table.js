// Объединение и разделение ячеек по образцу CKEditor: с соседней справа или снизу; разделить по вертикали (два столбца)
// или по горизонтали (две строки). Ячейка хранит абзацы и списки: при объединении содержимое второй ячейки идёт после первой.
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap, cellAround } from '@tiptap/pm/tables';

function located(state) {
  const sel = state.selection;
  const $cell = sel instanceof CellSelection ? sel.$anchorCell : cellAround(sel.$from);
  if (!$cell) return null;
  const table = $cell.node(-1);
  const start = $cell.start(-1);
  const map = TableMap.get(table);
  const pos = $cell.pos - start;
  return { table, start, map, pos, cell: table.nodeAt(pos), rect: map.findCell(pos) };
}

function rowStarts(table) {
  const out = [];
  let offset = 0;
  table.forEach((row) => {
    out.push(offset);
    offset += row.nodeSize;
  });
  return out;
}

function halves(colwidth, count) {
  if (!Array.isArray(colwidth) || colwidth.length !== count) return [null, null];
  return [colwidth.slice(0, Math.ceil(count / 2)), colwidth.slice(Math.ceil(count / 2))];
}

function splitWidth(colwidth) {
  if (!Array.isArray(colwidth) || colwidth.length !== 1 || !colwidth[0]) return [null, null];
  const a = Math.ceil(colwidth[0] / 2);
  return [[a], [Math.max(1, colwidth[0] - a)]];
}

function emptyCell(type, attrs) {
  return type.createAndFill({ ...attrs, colwidth: attrs.colwidth ?? null });
}

function placeCursor(tr, cellPos) {
  const $pos = tr.doc.resolve(cellPos + 2);
  tr.setSelection(TextSelection.near($pos));
  return tr;
}

/** Можно ли объединить текущую ячейку с соседней: 'right' или 'down'. Соседняя должна быть той же высоты (ширины). */
export function mergeWith(direction) {
  return (state, dispatch) => {
    const at = located(state);
    if (!at) return false;
    const { map, rect, table, start } = at;
    const right = direction === 'right';
    if (right ? rect.right >= map.width : rect.bottom >= map.height) return false;
    const otherPos = right ? map.map[rect.top * map.width + rect.right] : map.map[rect.bottom * map.width + rect.left];
    const other = map.findCell(otherPos);
    if (right ? other.top !== rect.top || other.bottom !== rect.bottom : other.left !== rect.left || other.right !== rect.right) return false;
    if (!dispatch) return true;

    const a = at.cell;
    const b = table.nodeAt(otherPos);
    const isEmpty = (cell) => cell.childCount === 1 && cell.firstChild.type.name === 'paragraph' && cell.firstChild.content.size === 0;
    const content = isEmpty(a) ? b.content : isEmpty(b) ? a.content : a.content.append(b.content);
    const attrs = right
      ? { ...a.attrs, colspan: a.attrs.colspan + b.attrs.colspan, colwidth: a.attrs.colwidth && b.attrs.colwidth ? [...a.attrs.colwidth, ...b.attrs.colwidth] : null }
      : { ...a.attrs, rowspan: a.attrs.rowspan + b.attrs.rowspan };
    const merged = a.type.create(attrs, content);

    const tr = state.tr;
    tr.delete(start + otherPos, start + otherPos + b.nodeSize);
    tr.replaceWith(start + at.pos, start + at.pos + a.nodeSize, merged);
    dispatch(placeCursor(tr, start + at.pos).scrollIntoView());
    return true;
  };
}

/** Разделить по вертикали: ячейка становится двумя столбцами. Остальные ячейки того же столбца расширяются на новый. */
export function splitVertical() {
  return (state, dispatch) => {
    const at = located(state);
    if (!at) return false;
    if (!dispatch) return true;
    const { map, rect, table, start, cell } = at;
    const tr = state.tr;
    const span = cell.attrs.colspan;
    let keep;
    let added;
    if (span > 1) {
      const [w1, w2] = halves(cell.attrs.colwidth, span);
      keep = { ...cell.attrs, colspan: Math.ceil(span / 2), colwidth: w1 };
      added = { ...cell.attrs, colspan: span - Math.ceil(span / 2), colwidth: w2 };
    } else {
      const [w1, w2] = splitWidth(cell.attrs.colwidth);
      keep = { ...cell.attrs, colwidth: w1 };
      added = { ...cell.attrs, colwidth: w2 };
      const seen = new Set([at.pos]);
      for (let row = 0; row < map.height; row += 1) {
        const pos = map.map[row * map.width + rect.left];
        if (seen.has(pos)) continue;
        seen.add(pos);
        const node = table.nodeAt(pos);
        const width = Array.isArray(node.attrs.colwidth) ? [...node.attrs.colwidth] : null;
        if (width) {
          const i = rect.left - map.findCell(pos).left;
          const [x, y] = splitWidth([width[i]]);
          width.splice(i, 1, x?.[0] ?? null, y?.[0] ?? null);
        }
        tr.setNodeMarkup(start + pos, null, { ...node.attrs, colspan: node.attrs.colspan + 1, colwidth: width && width.every(Boolean) ? width : null });
      }
    }
    tr.setNodeMarkup(start + at.pos, null, keep);
    tr.insert(start + at.pos + cell.nodeSize, emptyCell(cell.type, { ...added, align: cell.attrs.align, background: cell.attrs.background }));
    dispatch(placeCursor(tr, start + at.pos + cell.nodeSize).scrollIntoView());
    return true;
  };
}

/** Разделить по горизонтали: ячейка становится двумя строками. Остальные ячейки той же строки вытягиваются на новую. */
export function splitHorizontal() {
  return (state, dispatch) => {
    const at = located(state);
    if (!at) return false;
    if (!dispatch) return true;
    const { map, rect, table, start, cell } = at;
    const tr = state.tr;
    const rows = rowStarts(table);
    const span = cell.attrs.rowspan;
    const blank = { ...cell.attrs, rowspan: 1 };
    if (span > 1) {
      const top = Math.ceil(span / 2);
      tr.setNodeMarkup(start + at.pos, null, { ...cell.attrs, rowspan: top });
      const row = rect.top + top;
      // Новая ячейка встаёт в строку row перед первой ячейкой, которая начинается в этой строке правее.
      let insertAt = null;
      for (let col = rect.right; col < map.width; col += 1) {
        const pos = map.map[row * map.width + col];
        if (map.findCell(pos).top === row) {
          insertAt = pos;
          break;
        }
      }
      if (insertAt === null) insertAt = rows[row] + table.child(row).nodeSize - 1;
      const ins = tr.mapping.map(start + insertAt);
      tr.insert(ins, emptyCell(cell.type, { ...blank, rowspan: span - top }));
      dispatch(placeCursor(tr, ins).scrollIntoView());
      return true;
    }
    const seen = new Set([at.pos]);
    for (let col = 0; col < map.width; col += 1) {
      const pos = map.map[rect.top * map.width + col];
      if (seen.has(pos)) continue;
      seen.add(pos);
      const node = table.nodeAt(pos);
      tr.setNodeMarkup(start + pos, null, { ...node.attrs, rowspan: node.attrs.rowspan + 1 });
    }
    const rowNode = table.child(rect.top);
    const after = start + rows[rect.top] + rowNode.nodeSize;
    tr.insert(after, rowNode.type.create(null, emptyCell(cell.type, blank)));
    dispatch(placeCursor(tr, after + 1).scrollIntoView());
    return true;
  };
}

export function inHeaderRow(state) {
  const at = located(state);
  if (!at) return false;
  const first = at.table.firstChild;
  let all = first.childCount > 0;
  first.forEach((c) => {
    if (c.type.spec.tableRole !== 'header_cell') all = false;
  });
  return all;
}
