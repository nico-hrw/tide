"use client";

import DesktopIsland from "@/components/island/DesktopIsland";

interface SidebarIslandProps {
    selectedDate?: Date;
    onSelect?: (date: Date) => void;
    compact?: boolean;
    onHoverChange?: (hovering: boolean) => void;
}

/**
 * Smart Island der Seitenleiste (Desktop): ein Quadrat unten links mit dem Monatsraster.
 * Die Karte wächst aus dem Quadrat über die Seitenleisten-Grenze (Portal in DesktopIsland).
 */
export default function SidebarIsland({ selectedDate, onSelect, compact = false, onHoverChange }: SidebarIslandProps) {
    return (
        <div className={compact ? 'flex-none py-2.5 flex justify-center' : 'flex-none p-3'}>
            <DesktopIsland
                slotClassName={compact ? 'block w-[38px] h-[40px]' : 'block aspect-square w-full'}
                selectedDate={selectedDate}
                onSelectDate={onSelect}
                compact={compact}
                onHoverChange={onHoverChange}
            />
        </div>
    );
}
