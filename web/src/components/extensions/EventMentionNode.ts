import { Node, mergeAttributes } from '@tiptap/core';

/**
 * Contact mention inside an event description. Stored as the token `[@name](tide://contact/<id>)` (see
 * lib/richDescription.ts), so the plain-text mirror keeps the same format as before the rich editor.
 */
export const EventMentionNode = Node.create({
    name: 'eventMention',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes() {
        return {
            id: { default: '', parseHTML: (el) => el.getAttribute('data-id') ?? '' },
            label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? '' },
        };
    },
    parseHTML() {
        return [{ tag: 'span[data-type="event-mention"]' }];
    },
    renderHTML({ node, HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes, {
            'data-type': 'event-mention',
            'data-id': node.attrs.id,
            'data-label': node.attrs.label,
            class: 'mention font-medium text-purple-700',
        }), `@${node.attrs.label}`];
    },
});
