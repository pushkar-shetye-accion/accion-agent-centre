<script setup lang="ts">
import { MODEL_IDS, getModelLabel, getModelColor } from "~/utils/models";
import { PRODUCT_SHORT, PRODUCT_TAGLINE } from "~/utils/brand";

const { claudeDir, set: setDir } = useClaudeDir();
const { agents, fetchAll: fetchAgents } = useAgents();
const { commands, fetchAll: fetchCommands } = useCommands();
const { plugins, fetchAll: fetchPlugins } = usePlugins();
const { skills, fetchAll: fetchSkills } = useSkills();
const { workflows, fetchAll: fetchWorkflows } = useWorkflows();
const { imports: githubImports, fetchImports } = useGithubImports();
const { settings, load: loadSettings } = useSettings();
const { listAll: listWorkflowRuns } = useWorkflowRuns();
const workflowRuns = ref<import("~/types").WorkflowRunSummary[]>([]);

const dirInput = ref("");
const settingDir = ref(false);

interface Suggestion {
  type: string;
  severity: "warning" | "info";
  message: string;
  target: { type: "agent" | "command" | "skill"; slug: string };
}
const suggestions = ref<Suggestion[]>([]);

// Animated counters
const animatedCounts = reactive({
  agents: 0,
  commands: 0,
  skills: 0,
  workflows: 0,
  plugins: 0,
});

function animateCounter(target: number, key: keyof typeof animatedCounts) {
  if (target === 0) {
    animatedCounts[key] = 0;
    return;
  }
  const duration = 600;
  const startTime = performance.now();
  function tick(now: number) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
    animatedCounts[key] = Math.round(eased * target);
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

onMounted(async () => {
  dirInput.value = claudeDir.value || "";
  await Promise.all([
    loadSettings(), 
    fetchPlugins(), 
    fetchSkills(),
    fetchWorkflows(),
    fetchImports('skills'),
    fetchImports('agents'),
    listWorkflowRuns(20).then((runs) => { workflowRuns.value = runs }).catch(() => { workflowRuns.value = [] }),
  ]);

  // Animate counters after data loads
  nextTick(() => {
    animateCounter(agents.value.length, "agents");
    animateCounter(commands.value.length, "commands");
    animateCounter(skills.value.length, "skills");
    animateCounter(workflows.value.length, "workflows");
    animateCounter(plugins.value.length, "plugins");
  });

  // Watch for data changes to re-animate
  watch(
    () => agents.value.length,
    (v) => animateCounter(v, "agents"),
  );
  watch(
    () => commands.value.length,
    (v) => animateCounter(v, "commands"),
  );
  watch(
    () => skills.value.length,
    (v) => animateCounter(v, "skills"),
  );
  watch(
    () => workflows.value.length,
    (v) => animateCounter(v, "workflows"),
  );
  watch(
    () => plugins.value.length,
    (v) => animateCounter(v, "plugins"),
  );

  try {
    suggestions.value = await $fetch<Suggestion[]>("/api/suggestions");
  } catch {
    // Non-critical
  }
});

async function changeDir() {
  settingDir.value = true;
  try {
    await setDir(dirInput.value);
    await Promise.all([
      fetchAgents(),
      fetchCommands(),
      fetchPlugins(),
      fetchSkills(),
      fetchWorkflows(),
      loadSettings(),
    ]);
  } finally {
    settingDir.value = false;
  }
}

const UNSET_KEY = 'unset';
const modelBreakdown = computed(() => {
  // Build initial counts from the canonical MODEL_IDS list — no hardcoded strings
  const counts: Record<string, number> = Object.fromEntries(
    [...MODEL_IDS, UNSET_KEY].map((k) => [k, 0])
  );
  for (const a of agents.value) {
    const m = a.frontmatter.model;
    const key = m && m in counts ? m : UNSET_KEY;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
});

const totalAgents = computed(() => agents.value.length);
const modelPercentages = computed(() => {
  if (!totalAgents.value) return {};
  const result: Record<string, number> = {};
  for (const [model, count] of Object.entries(modelBreakdown.value)) {
    if (count > 0) result[model] = (count / totalAgents.value) * 100;
  }
  return result;
});


const quickCreates = [
  { label: "New agent", to: "/agents?create=1" },
  { label: "New command", to: "/commands?create=1" },
  { label: "New skill", to: "/skills?create=1" },
  { label: "New workflow", to: "/workflows?create=1" },
  { label: "Open CLI", to: "/cli" },
];

const hasContent = computed(
  () =>
    agents.value.length > 0 ||
    commands.value.length > 0 ||
    skills.value.length > 0 ||
    workflows.value.length > 0 ||
    plugins.value.length > 0,
);

const statItems = computed(() => [
  {
    key: "agents" as const,
    to: "/agents",
    count: animatedCounts.agents,
    label: "Agents",
  },
  {
    key: "commands" as const,
    to: "/commands",
    count: animatedCounts.commands,
    label: "Commands",
  },
  {
    key: "skills" as const,
    to: "/skills",
    count: animatedCounts.skills,
    label: "Skills",
  },
  {
    key: "workflows" as const,
    to: "/workflows",
    count: animatedCounts.workflows,
    label: "Workflows",
  },
  {
    key: "plugins" as const,
    to: "/plugins",
    count: animatedCounts.plugins,
    label: "Plugins",
  },
]);

</script>

<template>
  <div class="desk">
    <div class="desk-mast">
      <div>
        <p class="desk-kicker">{{ PRODUCT_SHORT }}</p>
        <h1 class="desk-title">Today</h1>
        <p class="desk-tagline">{{ PRODUCT_TAGLINE }}</p>
      </div>
      <div class="desk-makes">
        <NuxtLink v-for="action in quickCreates" :key="action.to" :to="action.to">
          {{ action.label }}
        </NuxtLink>
      </div>
    </div>

    <div class="desk-counts">
      <NuxtLink v-for="item in statItems" :key="item.to" :to="item.to" class="desk-count">
        <span>{{ item.label }}</span>
        <strong>{{ item.count }}</strong>
      </NuxtLink>
    </div>

    <WelcomeOnboarding
      v-if="!hasContent"
      @created="(agent) => navigateTo(`/agents/${agent.slug}`)"
    />

    <div v-else class="desk-columns">
      <section>
        <div v-if="workflowRuns.length" class="desk-block">
          <WorkflowAttention :runs="workflowRuns" compact />
        </div>

        <div v-if="suggestions.length" class="desk-block">
          <h2>Needs a look <em>{{ suggestions.length }}</em></h2>
          <ol>
            <li v-for="(item, idx) in suggestions.slice(0, 6)" :key="idx">
              <NuxtLink :to="`/${item.target.type}s/${item.target.slug}`">
                {{ item.message }}
              </NuxtLink>
            </li>
          </ol>
        </div>

        <div class="desk-block">
          <div class="desk-block-head">
            <h2>Agents <em>{{ agents.length }}</em></h2>
            <NuxtLink to="/agents">Open the list</NuxtLink>
          </div>
          <p v-if="!agents.length" class="desk-empty">None yet. Start with New agent.</p>
          <ul v-else class="desk-roster">
            <li v-for="agent in agents.slice(0, 8)" :key="agent.slug">
              <NuxtLink :to="`/agents/${agent.slug}`">
                <span class="desk-name">{{ agent.frontmatter.name }}</span>
                <span class="desk-desc">{{ agent.frontmatter.description }}</span>
                <span v-if="agent.frontmatter.model" class="desk-meta">{{ getModelLabel(agent.frontmatter.model) }}</span>
              </NuxtLink>
            </li>
          </ul>
          <div v-if="agents.length" class="desk-models">
            <span v-for="(count, model) in modelBreakdown" :key="model">
              <i :style="{ background: getModelColor(model) }" />
              {{ getModelLabel(model) }} {{ count }}
            </span>
          </div>
        </div>
      </section>

      <aside>
        <div class="desk-block">
          <div class="desk-block-head">
            <h2>Commands <em>{{ commands.length }}</em></h2>
            <NuxtLink to="/commands">Open the list</NuxtLink>
          </div>
          <p v-if="!commands.length" class="desk-empty">None yet.</p>
          <ul v-else class="desk-slashes">
            <li v-for="cmd in commands.slice(0, 8)" :key="cmd.slug">
              <NuxtLink :to="`/commands/${cmd.slug}`">/{{ cmd.frontmatter.name }}</NuxtLink>
            </li>
          </ul>
        </div>

        <div class="desk-block">
          <h2>Elsewhere</h2>
          <ul class="desk-links">
            <li><NuxtLink to="/workflows">Workflows</NuxtLink></li>
            <li><NuxtLink to="/workflows/history">Run history</NuxtLink></li>
            <li><NuxtLink to="/graph">Relationship map</NuxtLink></li>
            <li><NuxtLink to="/explore">Templates</NuxtLink></li>
            <li><NuxtLink to="/cli">Terminal</NuxtLink></li>
            <li><NuxtLink to="/mcp">MCP servers</NuxtLink></li>
          </ul>
        </div>

        <details class="desk-config">
          <summary>Configuration folder</summary>
          <p>Claude stores agents, commands, and settings here. The usual place is ~/.claude.</p>
          <form @submit.prevent="changeDir">
            <input v-model="dirInput" class="field-input min-w-0 flex-1" placeholder="~/.claude" />
            <FolderPickButton compact prompt="Select the configuration folder" @pick="(path) => { dirInput = path }" />
            <button type="submit" :disabled="settingDir">Load</button>
          </form>
        </details>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.desk {
  max-width: 1080px;
  margin: 0 auto;
  padding: 28px 32px 64px;
}
.desk-mast {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 32px;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--border-default);
}
.desk-kicker {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--text-disabled);
}
.desk-title {
  margin-top: 6px;
  font-family: var(--font-display);
  font-size: 42px;
  line-height: 0.95;
  font-weight: 600;
  letter-spacing: -0.04em;
  color: var(--text-primary);
}
.desk-tagline {
  margin-top: 8px;
  font-size: 14px;
  color: var(--text-secondary);
}
.desk-makes {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  font-size: 13px;
}
.desk-makes a {
  color: var(--text-primary);
  border-bottom: 1px solid var(--border-emphasis);
}
.desk-counts {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
}
.desk-count {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px 0 16px;
  border-bottom: 1px solid var(--border-default);
}
.desk-count + .desk-count {
  padding-left: 20px;
  border-left: 1px solid var(--border-subtle);
}
.desk-count span {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-disabled);
}
.desk-count strong {
  font-family: var(--font-display);
  font-size: 36px;
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1;
  color: var(--text-primary);
}
.desk-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.7fr);
  gap: 48px;
  padding-top: 28px;
}
.desk-block + .desk-block {
  margin-top: 32px;
}
.desk-block h2,
.desk-block-head h2 {
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}
.desk-block h2 em,
.desk-block-head h2 em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-disabled);
  margin-left: 6px;
}
.desk-block-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.desk-block-head a,
.desk-links a,
.desk-slashes a,
.desk-roster a .desk-name {
  color: var(--text-primary);
}
.desk-block-head a {
  font-size: 12px;
  color: var(--accent);
}
.desk-block ol,
.desk-roster,
.desk-slashes,
.desk-links {
  margin-top: 12px;
}
.desk-block ol {
  list-style: decimal;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.desk-block ol a {
  font-size: 13px;
  color: var(--text-secondary);
}
.desk-roster {
  display: flex;
  flex-direction: column;
}
.desk-roster li + li {
  border-top: 1px solid var(--border-subtle);
}
.desk-roster a {
  display: grid;
  grid-template-columns: minmax(120px, 180px) minmax(0, 1fr) auto;
  gap: 12px;
  align-items: baseline;
  padding: 10px 0;
}
.desk-name {
  font-size: 14px;
  font-weight: 550;
}
.desk-desc {
  font-size: 12px;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.desk-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-disabled);
}
.desk-models {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 10px;
  font-size: 11px;
  color: var(--text-secondary);
}
.desk-models i {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 99px;
  margin-right: 4px;
}
.desk-slashes,
.desk-links {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.desk-slashes a {
  font-family: var(--font-mono);
  font-size: 13px;
}
.desk-links a {
  font-size: 14px;
  border-bottom: 1px solid transparent;
}
.desk-links a:hover,
.desk-slashes a:hover,
.desk-makes a:hover {
  border-bottom-color: currentColor;
}
.desk-empty {
  margin-top: 8px;
  font-size: 13px;
  color: var(--text-tertiary);
}
.desk-config {
  margin-top: 36px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.desk-config summary {
  cursor: pointer;
  color: var(--text-secondary);
}
.desk-config p {
  margin: 8px 0;
  line-height: 1.5;
}
.desk-config form {
  display: flex;
  gap: 8px;
}
.desk-config button {
  font-size: 12px;
  padding: 0 10px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  color: var(--text-primary);
}
@media (max-width: 800px) {
  .desk { padding: 20px 16px 48px; }
  .desk-mast, .desk-columns { display: block; }
  .desk-makes { align-items: flex-start; margin-top: 16px; }
  .desk-counts { grid-template-columns: 1fr 1fr; }
  .desk-roster a { grid-template-columns: 1fr; gap: 2px; }
}
</style>
