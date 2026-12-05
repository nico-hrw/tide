import { createContext, useContext, useEffect } from 'react';

/** Lets a settings page tell the modal that a save is running, so the modal stays open meanwhile. Called with true on start and false on end; the modal counts. */
export const SettingsBusyContext = createContext<(busy: boolean) => void>(() => {});

/** Reports `active` to the surrounding settings modal for as long as the calling component is mounted. */
export function useReportBusy(active: boolean) {
    const report = useContext(SettingsBusyContext);
    useEffect(() => {
        if (!active) return;
        report(true);
        return () => report(false);
    }, [active, report]);
}
