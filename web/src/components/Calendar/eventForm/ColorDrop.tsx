'use client';

import React from 'react';

/** Width of one colour slot in px; the drop slides in these steps. */
const SLOT = 33;
const DROP_WIDTH = 56;

export interface ColorDropProps {
    colors: ReadonlyArray<{ key: string; name: string; bg: string }>;
    selectedKey: string;
    onSelect: (key: string) => void;
    /** Background around the colour row: draws the gap ring of the selected dot. */
    surface: string;
}

/**
 * The colour row under the coloured header. A drop of the header colour runs down to the chosen dot,
 * and changes its colour at the same speed as the header.
 */
export function ColorDrop({ colors, selectedKey, onSelect, surface }: ColorDropProps) {
    const index = Math.max(0, colors.findIndex((c) => c.key === selectedKey));
    const offset = index * SLOT - (colors.length * SLOT) / 2 + SLOT / 2 - DROP_WIDTH / 2;
    return (
        <div className="relative h-11">
            <svg
                aria-hidden="true"
                width={DROP_WIDTH}
                height={52}
                viewBox="0 0 56 52"
                className="absolute -top-3 transition-[left] duration-[350ms] ease-in-out"
                style={{ left: `calc(50% + ${offset}px)` }}
            >
                <path
                    className="transition-[fill] duration-[350ms] ease-in-out"
                    style={{ fill: colors[index]?.bg }}
                    d="M0 11 H56 V12 C42 12 45 23 45 34 A17 17 0 0 1 11 34 C11 23 14 12 0 12 Z"
                />
            </svg>
            <div role="radiogroup" aria-label="Farbe" className="relative flex justify-center pt-2">
                {colors.map((c) => {
                    const selected = c.key === selectedKey;
                    return (
                        <button
                            key={c.key}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={c.name}
                            title={c.name}
                            onClick={() => onSelect(c.key)}
                            className="grid h-7 place-items-center cursor-pointer"
                            style={{ width: SLOT }}
                        >
                            <span
                                className="h-[22px] w-[22px] rounded-full transition-[border-width] duration-[350ms]"
                                style={{ background: c.bg, border: `${selected ? 3 : 0}px solid ${surface}` }}
                            />
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
