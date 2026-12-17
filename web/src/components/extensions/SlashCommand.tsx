import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import tippy from 'tippy.js';
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { 
    Heading1, 
    Heading2, 
    List, 
    ListTodo, 
    Table as TableIcon,
    Bold,
    Italic,
    Strikethrough,
    Bookmark,
    CalendarSearch,
    Variable,
    ChevronDown
} from 'lucide-react';
import { openDropdownMenu } from './InlineDropdown';

import { useDataStore } from '@/store/useDataStore';

// Command List Component
const CommandList = forwardRef((props: any, ref) => {
    const [selectedIndex, setSelectedIndex] = useState(0);

    const selectItem = (index: number) => {
        const item = props.items[index];
        if (item) {
            props.command(item);
        }
    };

    useEffect(() => setSelectedIndex(0), [props.items]);

    useImperativeHandle(ref, () => ({
        onKeyDown: ({ event }: { event: KeyboardEvent }) => {
            if (event.key === 'ArrowUp') {
                setSelectedIndex((selectedIndex + props.items.length - 1) % props.items.length);
                return true;
            }
            if (event.key === 'ArrowDown') {
                setSelectedIndex((selectedIndex + 1) % props.items.length);
                return true;
            }
            if (event.key === 'Enter') {
                selectItem(selectedIndex);
                return true;
            }
            return false;
        },
    }));

    return (
        <div className="flex flex-col p-1 w-[220px] bg-t2-surface  backdrop-blur-md border border-t2-line  shadow-lg rounded-xl overflow-hidden text-sm z-[9999]" style={{ background: 'var(--t2-surface)', color: 'var(--t2-ink)', opacity: 1 }}>
            {props.items.length ? (
                props.items.map((item: any, index: number) => (
                    <button
                        className={`flex items-center gap-2 px-2 py-1.5 text-left rounded-lg transition-colors ${index === selectedIndex ? 'bg-t2-hover  text-t2-ink' : 'text-t2-ink-2  hover:bg-t2-hover '}`}
                        key={index}
                        onClick={() => selectItem(index)}
                    >
                        <div className="flex items-center justify-center w-5 h-5 opacity-70">
                            {item.icon}
                        </div>
                        <div className="font-medium">{item.title}</div>
                    </button>
                ))
            ) : (
                <div className="px-2 py-2 text-t2-ink-2 text-xs">No results</div>
            )}
        </div>
    );
});

CommandList.displayName = 'CommandList';

// Command Items Definition
const getSuggestionItems = ({ query }: { query: string }) => {
    const items = [
        {
            title: 'Heading 1',
            aliases: ['h1', 'heading1'],
            icon: <Heading1 size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).setNode('heading', { level: 1 }).run();
            },
        },
        {
            title: 'Heading 2',
            aliases: ['h2', 'heading2'],
            icon: <Heading2 size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).setNode('heading', { level: 2 }).run();
            },
        },
        {
            title: 'Heading 3',
            aliases: ['h3', 'heading3'],
            icon: <Heading2 size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).setNode('heading', { level: 3 }).run();
            },
        },
        {
            title: 'Task List',
            aliases: ['todo'],
            icon: <ListTodo size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).toggleTaskList().run();
            },
        },
        {
            title: 'Bullet List',
            aliases: ['ul', 'list', 'liste'],
            icon: <List size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).toggleBulletList().run();
            },
        },
        {
            title: 'Table',
            aliases: ['tabelle'],
            icon: <TableIcon size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
            },
        },
        {
            title: 'Dropdown',
            icon: <ChevronDown size={16} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
                // Opens the dropdown list at the cursor; the "/" text is removed first so the chip replaces it.
                const coords = editor.view.coordsAtPos(range.from);
                editor.chain().focus().deleteRange(range).run();
                openDropdownMenu(editor, coords.left, coords.bottom + 4, 'insert');
            },
        },
        {
            title: 'Bold',
            aliases: ['b', 'fett'],
            icon: <Bold size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).setBold().run();
            },
        },
        {
            title: 'Italic',
            aliases: ['i', 'kursiv'],
            icon: <Italic size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).setItalic().run();
            },
        },
        {
            title: 'Strikethrough',
            aliases: ['strike', 'durchgestrichen'],
            icon: <Strikethrough size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).toggleStrike().run();
            },
        },
        {
            title: 'Variablen',
            aliases: ['variable', 'var', 'variablen', 'formel', 'rechnen'],
            icon: <Variable size={16} />,
            command: ({ editor, range }: { editor: Editor; range: Range }) => {
                (editor.chain().focus().deleteRange(range) as unknown as {
                    insertVariablesBlock: (code?: string) => ReturnType<Editor['chain']>;
                }).insertVariablesBlock('zins = 3,9 %\n').run();
            },
        }
    ];

    if (useDataStore.getState().enabledExtensions.includes('references')) {
        items.push({
            title: 'Scan References',
            aliases: ['ref', 'scan', 'referenzen', 'scanner'],
            icon: <Bookmark size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).run();
                if (editor.commands.scanReferences) {
                    editor.commands.scanReferences();
                }
            },
        } as any);
    }

    if (useDataStore.getState().enabledExtensions.includes('smart_date_detection')) {
        items.push({
            title: 'Scan Dates',
            aliases: ['date', 'dates', 'datum'],
            icon: <CalendarSearch size={16} />,
            command: ({ editor, range }: any) => {
                editor.chain().focus().deleteRange(range).run();
                // Trigger the manual date scan listener registered in useDateDetection.
                window.dispatchEvent(new CustomEvent('tide:scan-dates'));
            },
        } as any);
    }

    const q = query.toLowerCase();
    return items.filter((item: { title: string; aliases?: string[] }) =>
        item.title.toLowerCase().startsWith(q) ||
        (item.aliases && item.aliases.some((alias: string) => alias.toLowerCase().startsWith(q)))
    ).slice(0, 4);
};

// Render Logic
const renderItems = () => {
    let component: ReactRenderer | null = null;
    let popup: any | null = null;

    return {
        onStart: (props: any) => {
            component = new ReactRenderer(CommandList, {
                props,
                editor: props.editor,
            });

            if (!props.clientRect) {
                return;
            }

            // Create a virtual element for positioning that accounts for scroll
            const getReferenceClientRect = () => {
                 const rect = props.clientRect();
                 return rect;
            };

            popup = tippy('body', {
                getReferenceClientRect,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: 'manual',
                placement: 'bottom-start',
                theme: 'headless',
                zIndex: 9999, // Ensure it's above everything
            });
            
            if (props.items && props.items.length > 0) {
                const topItem = props.items[0];
                const label = topItem.title || '';
                const q = props.query || '';
                if (q && label.toLowerCase().startsWith(q.toLowerCase())) {
                    document.documentElement.style.setProperty('--suggestion-remainder', `"${label.slice(q.length)}"`);
                } else {
                    document.documentElement.style.setProperty('--suggestion-remainder', '""');
                }
            } else {
                document.documentElement.style.setProperty('--suggestion-remainder', '""');
            }
        },
        onUpdate: (props: any) => {
            component?.updateProps(props);

            if (!props.clientRect) {
                return;
            }

            popup?.[0]?.setProps({
                getReferenceClientRect: props.clientRect,
            });
            
            if (props.items && props.items.length > 0) {
                const topItem = props.items[0];
                const label = topItem.title || '';
                const q = props.query || '';
                if (q && label.toLowerCase().startsWith(q.toLowerCase())) {
                    document.documentElement.style.setProperty('--suggestion-remainder', `"${label.slice(q.length)}"`);
                } else {
                    document.documentElement.style.setProperty('--suggestion-remainder', '""');
                }
            } else {
                document.documentElement.style.setProperty('--suggestion-remainder', '""');
            }
        },
        onKeyDown: (props: any) => {
            if (props.event.key === 'Escape') {
                popup?.[0]?.hide();
                return true;
            }
            if (props.event.key === 'Enter') {
                return (component?.ref as any)?.onKeyDown(props) || false;
            }
            return (component?.ref as any)?.onKeyDown?.(props) || false;
        },
        onExit: () => {
            popup?.[0]?.destroy();
            component?.destroy();
            document.documentElement.style.setProperty('--suggestion-remainder', '""');
        },
    };
};

export const SlashCommand = Extension.create({
    name: 'slashCommand',

    addOptions() {
        return {
            suggestion: {
                char: '/',
                command: ({ editor, range, props }: any) => {
                    props.command({ editor, range });
                },
            },
        };
    },

    addProseMirrorPlugins() {
        return [
            Suggestion({
                editor: this.editor,
                ...this.options.suggestion,
            }),
        ];
    },
});

export const slashCommandSuggestion = {
    items: getSuggestionItems,
    render: renderItems,
};
