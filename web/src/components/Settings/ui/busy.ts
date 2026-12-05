import { createContext, useContext, useEffect } from 'react';

/** Lets a settings page tell the modal that a save is running, so the modal stays open meanwhile. */
export const SettingsBusyContext = createContext<(busy: boolean) => void>(() => {});

/** Reports `active` to the surrounding settings modal for as long as the calling component is mounted. */
export function useReportBusy(active: boolean) {
    const setBusy = useContext(SettingsBusyContext);
    useEffect(() => {
        if (!active) return;
        setBusy(true);
        return () => setBusy(false);
    }, [active, setBusy]);
}
