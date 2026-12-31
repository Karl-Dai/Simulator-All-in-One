<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import {
  Activity,
  ArrowUpRight,
  Boxes,
  Cable,
  Gauge,
  Info,
  Settings2,
  LoaderCircle,
  Monitor,
  Moon,
  Network,
  Radio,
  RefreshCw,
  Siren,
  Star,
  Sun,
  X,
} from "@lucide/vue";
import { backend } from "./bridge";
import { locale, resolveLocale, roleLabel, t } from "./i18n";
import { PRODUCT_NAME, PRODUCT_SHORT_NAME, PRODUCT_REPOSITORY, PRODUCT_SUMMARY_EN, PRODUCT_SUMMARY_ZH } from "./product";
import type { Language, Preferences, RoleState, Snapshot } from "./types";
import StatusBadge from "../../ui/components/StatusBadge.vue";
import ErrorNotice from "../../ui/components/ErrorNotice.vue";
import SlToast from "../../ui/components/SlToast.vue";
import GlassLayer from "../../ui/glass/GlassLayer.vue";
import GlassLens from "../../ui/glass/GlassLens.vue";
import { glassMode } from "../../ui/glass/capability";

const glassSnapshotExclusions =
  "canvas, [data-glass-host], .protocol-card, .topbar, .workspace-footer, .workspace-summary";

const protocols = [
  {
    id: "iec104",
    title: "IEC 60870-5-104",
    icon: Network,
  },
  {
    id: "iec101",
    title: "IEC 60870-5-101",
    icon: Radio,
  },
  {
    id: "iec102",
    title: "IEC 60870-5-102",
    icon: Gauge,
  },
  {
    id: "modbus",
    title: "Modbus",
    icon: Cable,
  },
  {
    id: "pmu",
    title: "PMU",
    icon: Activity,
  },
  {
    id: "opcua",
    title: "OPC UA",
    icon: Boxes,
  },
  {
    id: "fecbus",
    title: "FECbus",
    icon: Siren,
  },
];
const snapshot = ref<Snapshot | null>(null);
const loading = ref(true);
const page = ref<"all" | "favorites" | "about">("all");
const busy = ref(new Set<string>());
const favoriteBusy = ref(new Set<string>());
const themeBusy = ref(false);
const languageBusy = ref(false);
const error = ref("");
const notice = ref("");
const noticeTone = ref<"success" | "warning">("success");
const prefsWarning = ref("");
const prefsWarningDismissed = ref(false);
const errorPanel = ref<HTMLElement | null>(null);
let previousFocus: HTMLElement | null = null;
let pendingOpener: HTMLElement | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

const roleTotal = computed(() => snapshot.value?.roles.length ?? protocols.length * 2);
const readyCount = computed(
  () => snapshot.value?.roles.filter((role) => role.ready).length ?? 0,
);
const favoriteCount = computed(
  () => snapshot.value?.preferences.favorites.length ?? 0,
);
const platformName = computed(
  () =>
    ({
      darwin: "macOS",
      windows: "Windows",
      linux: "Linux",
    })[snapshot.value?.platform ?? ""] ?? t("platform.fallback"),
);
const theme = computed(() => snapshot.value?.preferences.theme ?? "system");
const language = computed(
  () => snapshot.value?.preferences.language ?? "en",
);
const languageBadge = computed(() =>
  language.value === "auto" ? "Auto" : language.value === "en" ? "EN" : "中",
);
const languageLabel = computed(() =>
  language.value === "auto"
    ? t("lang.auto")
    : language.value === "zh-CN"
      ? "中文"
      : "English",
);
const visibleProtocols = computed(() =>
  protocols.filter(
    (protocol) =>
      page.value !== "favorites" ||
      roles(protocol.id).some((role) => isFavorite(role.id)),
  ),
);
function roles(protocol: string): RoleState[] {
  return (
    snapshot.value?.roles.filter((role) => role.protocol === protocol) ?? []
  );
}
function protocolTitle(protocol: string) {
  return protocols.find((item) => item.id === protocol)?.title ?? protocol;
}
function isFavorite(id: string) {
  return snapshot.value?.preferences.favorites.includes(id) ?? false;
}
function roleStatus(role: RoleState) {
  if (busy.value.has(role.id)) return t("role.launching");
  if (!role.ready) return t("role.repair");
  return snapshot.value?.preferences.recent[role.id]
    ? t("role.recent")
    : t("about.ready");
}
function notify(text: string, tone: "success" | "warning" = "success") {
  notice.value = text;
  noticeTone.value = tone;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice.value = "";
  }, 4200);
}
function message(value: unknown) {
  return value instanceof Error ? value.message : String(value);
}

const suiteVersion = computed(() => snapshot.value?.version?.trim() || "");

async function refresh() {
  loading.value = true;
  try {
    const next = await backend().Snapshot();
    // A readiness refresh can finish after a theme, favorite or launch write.
    if (snapshot.value) next.preferences = snapshot.value.preferences;
    snapshot.value = next;
    // Snapshot.warning is a persistent backend state: preferences could not be
    // restored, so saving is disabled until restart. Show it as a dismissible
    // banner instead of re-toasting it on every refresh. A new warning text
    // re-enables a dismissed banner; a transient Launch save failure stays a toast.
    if (next.warning) {
      if (next.warning !== prefsWarning.value) {
        prefsWarningDismissed.value = false;
      }
      prefsWarning.value = next.warning;
    } else {
      prefsWarning.value = "";
      prefsWarningDismissed.value = false;
    }
  } catch (cause) {
    error.value = message(cause);
  } finally {
    loading.value = false;
  }
}
async function launch(role: RoleState) {
  if (busy.value.has(role.id)) return;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!role.ready) {
    pendingOpener = opener;
    error.value = role.error || t("error.notReady");
    return;
  }
  busy.value = new Set([...busy.value, role.id]);
  try {
    const result = await backend().Launch(role.id);
    if (result.warning) {
      // The app started; only saving the recent list failed. Keep local recent entries untouched.
      notify(
        `${result.warning} ${t("toast.recentNotRecorded")}`,
        "warning",
      );
    } else {
      notify(
        t("toast.launched", {
          protocol: protocolTitle(role.protocol),
          role: roleLabel(role.name),
        }),
      );
      if (snapshot.value)
        snapshot.value.preferences.recent[role.id] = new Date().toISOString();
    }
  } catch (cause) {
    pendingOpener = opener;
    error.value = message(cause);
  } finally {
    const next = new Set(busy.value);
    next.delete(role.id);
    busy.value = next;
  }
}
async function toggleFavorite(role: RoleState) {
  if (favoriteBusy.value.has(role.id)) return;
  favoriteBusy.value = new Set([...favoriteBusy.value, role.id]);
  try {
    const prefs = await backend().SetFavorite(role.id, !isFavorite(role.id));
    if (snapshot.value) {
      const favorites = new Set(snapshot.value.preferences.favorites);
      if (prefs.favorites.includes(role.id)) favorites.add(role.id);
      else favorites.delete(role.id);
      snapshot.value.preferences.favorites = [...favorites];
    }
  } catch (cause) {
    error.value = message(cause);
  } finally {
    const next = new Set(favoriteBusy.value);
    next.delete(role.id);
    favoriteBusy.value = next;
  }
}
async function changeTheme(value: Preferences["theme"]) {
  if (themeBusy.value) return;
  themeBusy.value = true;
  try {
    const prefs = await backend().SetTheme(value);
    if (snapshot.value) snapshot.value.preferences.theme = prefs.theme;
  } catch (cause) {
    error.value = message(cause);
  } finally {
    themeBusy.value = false;
  }
}
async function cycleLanguage() {
  if (languageBusy.value) return;
  languageBusy.value = true;
  const order: Language[] = ["auto", "zh-CN", "en"];
  const next = order[(order.indexOf(language.value) + 1) % order.length];
  try {
    const prefs = await backend().SetLanguage(next);
    if (snapshot.value) snapshot.value.preferences.language = prefs.language;
  } catch (cause) {
    error.value = message(cause);
  } finally {
    languageBusy.value = false;
  }
}
watch(
  theme,
  (value) => {
    document.documentElement.dataset.theme = value;
  },
  { immediate: true },
);
watch(
  locale,
  (value) => {
    document.documentElement.lang = value;
  },
  { immediate: true },
);
watch(language, (value) => setLocale(value), { immediate: true });
function setLocale(value: Language) {
  locale.value = resolveLocale(value);
}
watch(error, async (value, previous) => {
  if (value) {
    if (!previous) {
      previousFocus = pendingOpener ?? (document.activeElement as HTMLElement | null);
    }
    pendingOpener = null;
    await nextTick();
    if (error.value) errorPanel.value?.querySelector<HTMLButtonElement>("button")?.focus();
  } else {
    await nextTick();
    if (previousFocus?.isConnected) previousFocus.focus();
  }
});
function trapErrorFocus(event: KeyboardEvent) {
  if (event.key === "Tab") {
    event.preventDefault();
    errorPanel.value?.querySelector<HTMLButtonElement>("button")?.focus();
  }
}
onBeforeUnmount(() => clearTimeout(noticeTimer));
onMounted(refresh);
</script>

<template>
  <div class="shell sl-backdrop">
    <header class="topbar sl-glass">
      <div class="brand" :title="`${PRODUCT_NAME} (${PRODUCT_SHORT_NAME})`"><Boxes :size="20" aria-hidden="true" /><strong>{{ PRODUCT_SHORT_NAME }}</strong></div>
      <nav
        class="sl-glass"
        :aria-label="t('nav.main')"
        :data-glass-host="glassMode === 'webgl' ? '' : undefined"
      >
        <GlassLens v-if="glassMode === 'webgl'" :value="page === 'about' ? null : page" />
        <button
          data-glass-option=""
          :class="{ selected: page === 'all' }"
          :aria-current="page === 'all' ? 'page' : undefined"
          @click="page = 'all'"
        >
          <span v-if="page === 'all'" data-glass-highlight="" class="nav-highlight" aria-hidden="true" />
          <span class="nav-label">{{ t("nav.all") }}<span class="nav-count">{{ roleTotal }}</span></span>
        </button>
        <button
          data-glass-option=""
          :class="{ selected: page === 'favorites' }"
          :aria-current="page === 'favorites' ? 'page' : undefined"
          @click="page = 'favorites'"
        >
          <span v-if="page === 'favorites'" data-glass-highlight="" class="nav-highlight" aria-hidden="true" />
          <span class="nav-label">
            {{ t("nav.favorites") }}
            <Star
              v-if="favoriteCount"
              class="nav-star"
              :size="11"
              aria-hidden="true"
            />
            <span v-if="favoriteCount" class="nav-count">{{ favoriteCount }}</span>
          </span>
        </button>
      </nav>
      <div class="topbar-right">
        <button
          class="icon-button about-link sl-glass"
          :class="{ selected: page === 'about' }"
          :aria-label="t('about.entry')"
          :title="t('about.entry')"
          @click="page = 'about'"
        >
          <Settings2 :size="18" aria-hidden="true" />
        </button>
      </div>
    </header>
    <div
      v-if="prefsWarning && !prefsWarningDismissed"
      class="launcher-alert sl-glass"
      role="alert"
      data-launcher-prefs-warning=""
    >
      <Info :size="16" aria-hidden="true" />
      <span>{{ prefsWarning }}</span>
      <button
        type="button"
        class="launcher-alert__close"
        :aria-label="t('toast.close')"
        :title="t('toast.close')"
        @click="prefsWarningDismissed = true"
      >
        <X :size="15" aria-hidden="true" />
      </button>
    </div>

    <main>
      <div class="workspace" v-if="page !== 'about'">
        <div class="workspace-heading">
          <div>
            <h1>{{ t(page === 'favorites' ? 'nav.favorites' : 'grid.section') }}</h1>
            <p>{{ t('workspace.hint') }}</p>
          </div>
          <span class="workspace-summary sl-glass">{{ t('workspace.count', { n: visibleProtocols.length, m: page === 'favorites' ? favoriteCount : roleTotal }) }}</span>
        </div>
        <div
          v-if="page === 'favorites' && !favoriteCount && !loading"
          class="empty-state sl-glass"
        >
          <Star :size="28" aria-hidden="true" />
          <h2>{{ t("empty.title") }}</h2>
          <p>{{ t("empty.body") }}</p>
          <button class="ghost-button sl-glass" @click="page = 'all'">
            {{ t("empty.browse") }} <ArrowUpRight :size="14" aria-hidden="true" />
          </button>
        </div>

        <section v-if="visibleProtocols.length" class="protocol-grid" :class="{ 'favorites-grid': page === 'favorites' }" :aria-label="t('grid.section')" :aria-busy="loading">
          <article
            v-for="protocol in visibleProtocols"
            :key="protocol.id"
            class="protocol-card sl-glass"
            :data-protocol="protocol.id"
            :data-glass-host="glassMode === 'webgl' ? '' : undefined"
          >
            <GlassLayer
              v-if="glassMode === 'webgl'"
              material="clear"
              :tint="0.64"
              :blur="14"
              :except="glassSnapshotExclusions"
              :swell="false"
              :pull="false"
            />
            <div class="card-head">
              <span class="protocol-symbol sl-glass">
                <component
                  :is="protocol.icon"
                  :size="19"
                  :stroke-width="1.7"
                  aria-hidden="true"
                />
              </span>
              <div class="protocol-identity">
                <h2>{{ protocol.title }}</h2>
                <p>{{ t(`purpose.${protocol.id}`) }}</p>
              </div>
            </div>
            <div class="role-list">
              <template v-if="roles(protocol.id).length">
                <div
                  v-for="role in roles(protocol.id)"
                  :key="role.id"
                  v-show="page !== 'favorites' || isFavorite(role.id)"
                  class="role-row"
                  :class="{ 'is-busy': busy.has(role.id), 'is-unavailable': !role.ready }"
                >
                  <button
                    class="launch-button"
                    :aria-label="
                      t('role.openAria', {
                        protocol: protocol.title,
                        role: roleLabel(role.name),
                      })
                    "
                    :title="role.product"
                    :disabled="busy.has(role.id)"
                    :aria-busy="busy.has(role.id)"
                    :class="{ unavailable: !role.ready }"
                    @click="launch(role)"
                  >
                    <span class="role-identity"><strong>{{ roleLabel(role.name) }}</strong><StatusBadge class="role-status" :label="roleStatus(role)" :tone="role.ready ? 'neutral' : 'danger'" :busy="busy.has(role.id)" /></span
                    ><span class="launch-action"
                      ><span>{{ busy.has(role.id) ? t('role.launching') : role.ready ? t('role.open') : t('role.details') }}</span><LoaderCircle
                        v-if="busy.has(role.id)"
                        class="spin"
                        :size="15"
                        aria-hidden="true" /><template v-else
                        ><ArrowUpRight
                          :size="15"
                          aria-hidden="true" /></template
                    ></span>
                  </button>
                  <button
                    class="favorite-button"
                    :aria-label="
                      t(isFavorite(role.id) ? 'role.favAria.off' : 'role.favAria.on', {
                        protocol: protocol.title,
                        role: roleLabel(role.name),
                      })
                    "
                    :aria-pressed="isFavorite(role.id)"
                    :disabled="favoriteBusy.has(role.id)"
                    :title="t(isFavorite(role.id) ? 'role.favAria.off' : 'role.favAria.on', { protocol: protocol.title, role: roleLabel(role.name) })"
                    @click="toggleFavorite(role)"
                  >
                    <Star
                      :size="15"
                      :fill="isFavorite(role.id) ? 'currentColor' : 'none'"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </template>
              <div v-else class="roles-loading">
                {{ loading ? t("roles.loading") : t("roles.missing") }}
              </div>
            </div>
          </article>
        </section>
      </div>

      <div v-else class="workspace about-page">
        <h1>{{ t("about.title") }}</h1>
        <p class="about-description"><span lang="en">{{ PRODUCT_SUMMARY_EN }}</span><span lang="zh-CN">{{ PRODUCT_SUMMARY_ZH }}</span></p>
        <p class="about-meta">
          {{ t("about.suite") }} · {{ suiteVersion ? `v${suiteVersion}` : t("about.unknownVersion") }} ·
          {{ platformName }} / {{ snapshot?.architecture ?? "—" }} ·
          {{
            t("about.protocols", {
              n: protocols.length,
              m: roleTotal,
            })
          }}
          · {{ t("about.fullUpdate") }}
        </p>
        <h2 class="section-title">{{ t("about.components") }}</h2>
        <div class="component-table sl-flat">
          <div v-for="role in snapshot?.roles ?? []" :key="role.id">
            <span>{{ role.product }}</span
            ><span :class="{ 'component-error': !role.ready }">{{
              role.ready ? t("about.ready") : t("role.repair")
            }}</span>
          </div>
        </div>
        <div class="theme-setting">
          <div><strong>{{ t('settings.language') }}</strong></div>
          <button class="lang-button ghost-button sl-glass" :disabled="languageBusy || !snapshot" :aria-busy="languageBusy" :aria-label="t('lang.aria', { label: languageLabel })" @click="cycleLanguage">{{ languageLabel }}<span>{{ languageBadge }}</span></button>
        </div>
        <div class="theme-setting">
          <div>
            <strong>{{ t("about.themeTitle") }}</strong>
            <p>{{ t("about.themeHint") }}</p>
          </div>
          <div class="theme-options sl-glass" :aria-label="t('about.themeAria')">
            <button
              v-for="option in [
                { id: 'system', label: t('theme.system'), icon: Monitor },
                { id: 'light', label: t('theme.light'), icon: Sun },
                { id: 'dark', label: t('theme.dark'), icon: Moon },
              ] as const"
              :key="option.id"
              :disabled="themeBusy || !snapshot"
              :aria-busy="themeBusy"
              :aria-pressed="theme === option.id"
              :class="{ active: theme === option.id }"
              @click="changeTheme(option.id as Preferences['theme'])"
            >
              <component :is="option.icon" :size="14" aria-hidden="true" />{{
                option.label
              }}
            </button>
          </div>
        </div>
        <p class="about-copyright">{{ t("about.copyright") }} <a :href="PRODUCT_REPOSITORY" target="_blank" rel="noopener noreferrer">{{ PRODUCT_SHORT_NAME }} · GitHub</a></p>
      </div>
    </main>
    <footer class="workspace-footer sl-glass">
      <span>{{ t('workspace.independent') }}</span>
      <button class="readiness" :class="{ incomplete: !loading && readyCount < roleTotal }" :disabled="loading" :title="t('readiness.title')" @click="refresh">
        <LoaderCircle v-if="loading" class="spin" :size="13" aria-hidden="true" />
        <RefreshCw v-else :size="13" aria-hidden="true" />
        {{ loading ? t('readiness.checking') : t('readiness.ready', {ready: readyCount, total: roleTotal}) }}
      </button>
    </footer>
    <SlToast
      class="launcher-toast"
      :open="Boolean(notice)"
      :message="notice"
      :tone="noticeTone"
      :close-label="t('toast.close')"
      :except="glassSnapshotExclusions"
      webgl
      @close="notice = ''"
    />
    <div
      v-if="error"
      class="error-backdrop sl-scrim"
      @keydown.esc="error = ''"
      @keydown="trapErrorFocus"
    >
      <section
        ref="errorPanel"
        class="error-dialog sl-glass-strong"
        :data-glass-host="glassMode === 'webgl' ? '' : undefined"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="error-title"
      >
        <GlassLayer
          v-if="glassMode === 'webgl'"
          material="clear"
          :tint="0.78"
          :blur="16"
          :except="glassSnapshotExclusions"
          :swell="false"
          :pull="false"
        />
        <div class="error-icon"><Info :size="22" aria-hidden="true" /></div>
        <h2 id="error-title">{{ t("error.title") }}</h2>
        <ErrorNotice :message="error" :close-label="t('error.dismiss')" @close="error = ''" />
        <p class="error-help">{{ t("error.help") }}</p>
      </section>
    </div>
  </div>
</template>
