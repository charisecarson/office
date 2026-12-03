import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const voiceKey = new PluginKey('voice');

// Промежуточный текст: виджет у курсора, в документ не попадает.
export function voicePlugin() {
  return new Plugin({
    key: voiceKey,
    state: {
      init: () => '',
      apply: (tr, value) => {
        const meta = tr.getMeta(voiceKey);
        return meta === undefined ? value : meta;
      },
    },
    props: {
      decorations(state) {
        const text = voiceKey.getState(state);
        if (!text) return null;
        const widget = () => {
          const span = document.createElement('span');
          span.className = 'voice-interim';
          span.setAttribute('aria-hidden', 'true');
          span.contentEditable = 'false';
          span.textContent = ` ${text}`;
          return span;
        };
        return DecorationSet.create(state.doc, [Decoration.widget(state.selection.head, widget, { side: 1, key: `voice:${text}` })]);
      },
    },
  });
}
