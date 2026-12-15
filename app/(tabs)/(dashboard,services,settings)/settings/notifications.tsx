import { router } from "expo-router";
import { Cloud, EyeOff } from "lucide-react-native";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { BackHeader } from "@/components/common/back-header";
import { BackendStatusPill } from "@/components/ui/backend-status-pill";
import { SettingsGroup } from "@/components/settings/settings-group";
import { SettingsRow } from "@/components/settings/settings-row";
import { SettingsToggleRow } from "@/components/settings/settings-toggle-row";
import { DefaultSegments } from "@/components/settings/default-segments";
import { hiddenChecksSummary, useHiddenCheckGroups } from "@/hooks/use-hidden-check-groups";
import type { IssueBannerMode } from "@/lib/config-types";
import { useConfigStore } from "@/store/config-store";
import { isWebSlotPending, useBackendStore } from "@/store/backend-store";

const BANNER_MODES: readonly { value: IssueBannerMode; label: string }[] = [
  { value: "banner", label: "Banner" },
  { value: "icon", label: "Icon" },
  { value: "off", label: "Off" },
];

export default function NotificationsSettingsScreen() {
  const notifEnabled = useConfigStore((s) => s.notificationSettings.enabled);
  const torrentCompleted = useConfigStore((s) => s.notificationSettings.torrentCompleted);
  const sabnzbdCompleted = useConfigStore((s) => s.notificationSettings.sabnzbdCompleted);
  const nzbgetCompleted = useConfigStore((s) => s.notificationSettings.nzbgetCompleted);
  const radarrDownloaded = useConfigStore((s) => s.notificationSettings.radarrDownloaded);
  const sonarrDownloaded = useConfigStore((s) => s.notificationSettings.sonarrDownloaded);
  const radarrGrabbed = useConfigStore((s) => s.notificationSettings.radarrGrabbed);
  const sonarrGrabbed = useConfigStore((s) => s.notificationSettings.sonarrGrabbed);
  const serviceOffline = useConfigStore((s) => s.notificationSettings.serviceOffline);
  const overseerrNewRequest = useConfigStore((s) => s.notificationSettings.overseerrNewRequest);
  const setNotifSetting = useConfigStore((s) => s.setNotificationSetting);
  const webSlotPending = useBackendStore((s) => isWebSlotPending(s));
  const issueBanners = useConfigStore((s) => s.issueBanners);
  const setIssueBannerSetting = useConfigStore((s) => s.setIssueBannerSetting);
  const hiddenGroups = useHiddenCheckGroups();

  return (
    <ScreenWrapper>
      <BackHeader title="Notifications" />

      <SettingsGroup
        title="Notifications"
        footer="Apply to all dashboards. Open a specific instance in Services to override per-instance."
      >
        <SettingsToggleRow
          label="Enable notifications"
          description="Master switch for in-app banners and backend pushes"
          value={notifEnabled}
          onValueChange={(v) => setNotifSetting("enabled", v)}
        />
        {notifEnabled ? (
          <SettingsToggleRow
            label="Torrent completed"
            value={torrentCompleted}
            onValueChange={(v) => setNotifSetting("torrentCompleted", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="SABnzbd completed"
            value={sabnzbdCompleted}
            onValueChange={(v) => setNotifSetting("sabnzbdCompleted", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="NZBGet completed"
            value={nzbgetCompleted}
            onValueChange={(v) => setNotifSetting("nzbgetCompleted", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="Movie grabbed"
            description="When Radarr sends a release to your download client"
            value={radarrGrabbed}
            onValueChange={(v) => setNotifSetting("radarrGrabbed", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="Movie downloaded"
            value={radarrDownloaded}
            onValueChange={(v) => setNotifSetting("radarrDownloaded", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="Episode grabbed"
            description="When Sonarr sends a release to your download client"
            value={sonarrGrabbed}
            onValueChange={(v) => setNotifSetting("sonarrGrabbed", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="Episode downloaded"
            value={sonarrDownloaded}
            onValueChange={(v) => setNotifSetting("sonarrDownloaded", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="Service offline"
            value={serviceOffline}
            onValueChange={(v) => setNotifSetting("serviceOffline", v)}
          />
        ) : null}
        {notifEnabled ? (
          <SettingsToggleRow
            label="New Seerr request"
            description="Only for Seerr instances signed in as an admin or an account that can manage requests."
            value={overseerrNewRequest}
            onValueChange={(v) => setNotifSetting("overseerrNewRequest", v)}
          />
        ) : null}
        <SettingsRow
          icon={Cloud}
          label="Backend"
          subtitle={
            webSlotPending
              ? "Configuration edited on the web · tap to apply"
              : "Self-host for real push notifications when the app is closed"
          }
          subtitleTone={webSlotPending ? "warn" : "default"}
          onPress={() => router.push("/backend")}
          right={<BackendStatusPill />}
        />
      </SettingsGroup>

      {/* Outside the "Enable notifications" switch: these banners are on-screen
          status, not alerts. */}
      <SettingsGroup
        title="Issue banners"
        footer="On the Radarr, Sonarr, Lidarr, Prowlarr and Bindery screens. Open a specific instance in Services to override per-instance."
      >
        <DefaultSegments
          inset
          label="Health issues"
          options={BANNER_MODES}
          value={issueBanners.health}
          onChange={(v) => setIssueBannerSetting("health", v)}
        />
        <DefaultSegments
          inset
          label="Queue issues"
          options={BANNER_MODES}
          value={issueBanners.queue}
          onChange={(v) => setIssueBannerSetting("queue", v)}
        />
        <SettingsToggleRow
          label="Warnings as an icon only"
          description="Errors still get a banner"
          value={issueBanners.warningsAsIcon}
          onValueChange={(v) => setIssueBannerSetting("warningsAsIcon", v)}
        />
        <SettingsRow
          icon={EyeOff}
          label="Hidden health checks"
          subtitle={hiddenChecksSummary(hiddenGroups)}
          onPress={() => router.push("/settings/hidden-health-checks")}
        />
      </SettingsGroup>
    </ScreenWrapper>
  );
}
