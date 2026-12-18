'use client';

import React, { useEffect, useState } from 'react';
import { useDataStore } from '@/store/useDataStore';

interface IconProps {
    size?: number;
    className?: string;
}

interface SnowflakeSpec {
    left: number;
    size: number;
    duration: number;
    delay: number;
    drift: number;
    opacity: number;
}

const SNOWFLAKES: readonly SnowflakeSpec[] = [
    { left: 3, size: 4, duration: 14, delay: -3, drift: 16, opacity: 0.55 },
    { left: 7, size: 3, duration: 19, delay: -11, drift: -14, opacity: 0.4 },
    { left: 11, size: 5, duration: 12, delay: -6, drift: 20, opacity: 0.6 },
    { left: 15, size: 3.5, duration: 17, delay: -14, drift: -18, opacity: 0.45 },
    { left: 19, size: 4.5, duration: 15, delay: -2, drift: 12, opacity: 0.5 },
    { left: 23, size: 3, duration: 21, delay: -9, drift: -12, opacity: 0.38 },
    { left: 27, size: 5.5, duration: 13, delay: -4, drift: 22, opacity: 0.62 },
    { left: 31, size: 3.5, duration: 18, delay: -15, drift: -16, opacity: 0.42 },
    { left: 35, size: 4, duration: 16, delay: -7, drift: 14, opacity: 0.52 },
    { left: 39, size: 3, duration: 20, delay: -12, drift: -20, opacity: 0.36 },
    { left: 43, size: 5, duration: 14, delay: -1, drift: 18, opacity: 0.58 },
    { left: 47, size: 4, duration: 17, delay: -8, drift: -14, opacity: 0.48 },
    { left: 52, size: 3.5, duration: 19, delay: -5, drift: 16, opacity: 0.44 },
    { left: 56, size: 5.5, duration: 12, delay: -10, drift: -22, opacity: 0.6 },
    { left: 60, size: 3, duration: 22, delay: -16, drift: 12, opacity: 0.36 },
    { left: 64, size: 4.5, duration: 15, delay: -3, drift: -16, opacity: 0.52 },
    { left: 68, size: 4, duration: 16, delay: -13, drift: 20, opacity: 0.48 },
    { left: 72, size: 3.5, duration: 18, delay: -6, drift: -12, opacity: 0.42 },
    { left: 76, size: 5, duration: 13, delay: -11, drift: 18, opacity: 0.58 },
    { left: 80, size: 3, duration: 20, delay: -4, drift: -18, opacity: 0.38 },
    { left: 84, size: 4.5, duration: 15, delay: -9, drift: 14, opacity: 0.54 },
    { left: 88, size: 4, duration: 17, delay: -1, drift: -15, opacity: 0.46 },
    { left: 92, size: 5, duration: 14, delay: -7, drift: 16, opacity: 0.56 },
    { left: 96, size: 3.5, duration: 19, delay: -14, drift: -14, opacity: 0.42 },
    { left: 49, size: 4, duration: 16, delay: -18, drift: 10, opacity: 0.45 },
    { left: 86, size: 3, duration: 21, delay: -17, drift: -10, opacity: 0.36 },
];

const STRING_LIGHT_BULBS: readonly { x: number; y: number; color: string; delay: number }[] = [
    { x: 10, y: 7.5, color: '#FBBF24', delay: 0.0 },
    { x: 30, y: 8.5, color: '#EF4444', delay: 0.6 },
    { x: 50, y: 7.5, color: '#34D399', delay: 1.2 },
    { x: 70, y: 8.5, color: '#60A5FA', delay: 0.3 },
    { x: 90, y: 7.5, color: '#FBBF24', delay: 0.9 },
    { x: 110, y: 8.5, color: '#EF4444', delay: 1.5 },
];

/**
 * Returns true when the active app palette is 'christmas' (hydration-safe).
 */
export function useIsChristmasTheme(): boolean {
    const isChristmas = useDataStore((s) => s.appPalette === 'christmas');
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        setMounted(true);
    }, []);
    return mounted && isChristmas;
}

/**
 * Gingerbread house icon replacing the Home icon in Christmas mode.
 */
export function GingerbreadHouseIcon({ size = 16, className = '' }: IconProps) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            className={className}
            aria-hidden="true"
        >
            <path d="M4 11.5V20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8.5L12 5 4 11.5Z" fill="#B86B3B" />
            <path d="M2.5 12 12 4l9.5 8" stroke="#F8FAFC" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M2.5 12 12 4l9.5 8" stroke="#E2E8F0" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="9.75" y="13.5" width="4.5" height="7.5" rx="2.25" fill="#7C3F1D" />
            <circle cx="12" cy="9.5" r="1.35" fill="#D9383E" />
            <path d="M4.5 21h15" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
    );
}

/**
 * Baked cookie icon replacing the Plugin icon in Christmas mode.
 */
export function CookieIcon({ size = 16, className = '' }: IconProps) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            className={className}
            aria-hidden="true"
        >
            <path
                d="M12 2.5a9.5 9.5 0 1 0 9.48 10.1 3.2 3.2 0 0 1-2.85-2.05 3.1 3.1 0 0 1-3.35-3.35A3.2 3.2 0 0 1 13.23 2.6c-.4-.06-.81-.1-1.23-.1Z"
                fill="#D4944A"
                stroke="#9C6024"
                strokeWidth="1.2"
            />
            <circle cx="8.5" cy="9.5" r="1.2" fill="#5B3314" />
            <circle cx="13.5" cy="14.5" r="1.3" fill="#5B3314" />
            <circle cx="8.5" cy="15.5" r="1.05" fill="#5B3314" />
            <circle cx="15" cy="10" r="0.95" fill="#5B3314" />
        </svg>
    );
}

/**
 * Candy cane icon replacing the Workspace icon in Christmas mode.
 */
export function CandyCaneIcon({ size = 16, className = '' }: IconProps) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            className={className}
            aria-hidden="true"
        >
            <path
                d="M14.5 20.5V9.25a4.25 4.25 0 1 0-8.5 0"
                stroke="#F8FAFC"
                strokeWidth="3.8"
                strokeLinecap="round"
            />
            <path
                d="M14.5 20.5V9.25a4.25 4.25 0 1 0-8.5 0"
                stroke="#D9383E"
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeDasharray="2.8 3.2"
            />
            <path
                d="M14.5 20.5V9.25a4.25 4.25 0 1 0-8.5 0"
                stroke="#CBD5E1"
                strokeWidth="0.5"
                strokeLinecap="round"
            />
        </svg>
    );
}

/**
 * Snow cap draped along the top inside rim of Smart Island.
 */
export function ChristmasSmartIslandSnow({ compact = false }: { compact?: boolean }) {
    const isChristmas = useIsChristmasTheme();
    if (!isChristmas) return null;

    return (
        <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-0 left-0 right-0 z-20 overflow-hidden ${
                compact ? 'h-[10px]' : 'h-[13px]'
            }`}
        >
            <svg
                viewBox="0 0 200 16"
                preserveAspectRatio="none"
                className="h-full w-full block"
            >
                <path
                    d="M0,0 L200,0 L200,6 C186,12 172,4 158,9 C144,14 130,5 114,10 C98,15 84,5 68,9 C52,13 38,4 22,9 C10,12 4,7 0,5 Z"
                    className="fill-[#F3F8FC] dark:fill-white/95"
                />
                <path
                    d="M0,5 C4,7 10,12 22,9 C38,4 52,13 68,9 C84,5 98,15 114,10 C130,5 144,14 158,9 C172,4 186,12 200,6"
                    fill="none"
                    className="stroke-[#BFD5E8]/80 dark:stroke-white/40"
                    strokeWidth="1.2"
                />
            </svg>
        </div>
    );
}

/**
 * Cozy string lights hanging along the bottom border of the desktop tab bar.
 */
export function ChristmasStringLights() {
    const isChristmas = useIsChristmasTheme();
    if (!isChristmas) return null;

    const segments = 14;

    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 right-0 -bottom-[11px] z-[31] h-[14px] overflow-hidden"
        >
            <div className="flex w-full items-start">
                {Array.from({ length: segments }).map((_, segIdx) => (
                    <svg
                        key={segIdx}
                        viewBox="0 0 120 14"
                        className="h-[14px] w-[120px] shrink-0 overflow-visible"
                    >
                        <path
                            d="M0,1 Q20,8 40,2 Q60,8 80,2 Q100,8 120,1"
                            fill="none"
                            stroke="#2D5A3E"
                            strokeWidth="1.25"
                        />
                        {STRING_LIGHT_BULBS.map((b, i) => (
                            <g
                                key={i}
                                className="christmas-bulb"
                                style={{
                                    animation: `christmas-bulb-twinkle 2.8s ease-in-out ${b.delay + (segIdx % 3) * 0.35}s infinite`,
                                }}
                            >
                                <rect x={b.x - 1.2} y={b.y - 3.2} width="2.4" height="2.2" rx="0.5" fill="#1E3F2B" />
                                <ellipse cx={b.x} cy={b.y + 0.5} rx="2.3" ry="3.1" fill={b.color} />
                                <ellipse cx={b.x} cy={b.y + 0.5} rx="4.2" ry="4.6" fill={b.color} opacity="0.24" />
                            </g>
                        ))}
                    </svg>
                ))}
            </div>
        </div>
    );
}

/**
 * Global viewport decorations for Christmas mode: subtle falling snow + bottom snowdrift.
 */
export function ChristmasViewportEffects() {
    const isChristmas = useIsChristmasTheme();
    if (!isChristmas) return null;

    return (
        <>
            <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 z-[25] overflow-hidden"
            >
                {SNOWFLAKES.map((flake, idx) => (
                    <span
                        key={idx}
                        className="christmas-snowflake absolute top-0 rounded-full bg-[#B5CFE5] dark:bg-white"
                        style={
                            {
                                left: `${flake.left}%`,
                                width: `${flake.size}px`,
                                height: `${flake.size}px`,
                                opacity: flake.opacity,
                                animation: `christmas-snow-fall ${flake.duration}s linear ${flake.delay}s infinite`,
                                '--snow-drift': `${flake.drift}px`,
                            } as React.CSSProperties
                        }
                    />
                ))}
            </div>

            <div
                aria-hidden="true"
                className="pointer-events-none fixed bottom-0 left-0 right-0 z-[28] h-[16px] sm:h-[20px] overflow-hidden"
            >
                <svg
                    viewBox="0 0 1440 24"
                    preserveAspectRatio="none"
                    className="h-full w-full block"
                >
                    <path
                        d="M0,24 L0,13 C90,4 180,17 270,11 C360,5 450,16 540,10 C630,4 720,17 810,11 C900,5 990,16 1080,10 C1170,4 1260,15 1350,10 C1395,7 1422,11 1440,13 L1440,24 Z"
                        className="fill-[#EAF2F8]/90 dark:fill-white/20"
                    />
                    <path
                        d="M0,24 L0,17 C110,11 220,20 330,15 C440,10 550,20 660,15 C770,10 880,20 990,15 C1100,10 1210,19 1320,15 C1380,13 1415,16 1440,17 L1440,24 Z"
                        className="fill-[#F6FAFD] dark:fill-white/35"
                    />
                </svg>
            </div>
        </>
    );
}
