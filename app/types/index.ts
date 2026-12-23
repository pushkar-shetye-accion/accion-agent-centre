export type AgentModel = 'opus' | 'sonnet' | 'haiku'
export type AgentMemory = 'user' | 'project' | 'local' | 'none'
export type AgentTool = 'Read' | 'Grep' | 'Glob' | 'Bash' | 'Write' | 'Edit'

export interface AgentFrontmatter {
  name: string
  description: string
  model?: AgentModel
  color?: string
  memory?: AgentMemory
  skills?: string[]
  tools?: AgentTool[]
}

export interface Agent {
  slug: string
  filename: string
  directory: string
  frontmatter: AgentFrontmatter
  body: string
  hasMemory: boolean
  filePath: string
}

export interface CommandFrontmatter {
  name: string
  description: string
  'argument-hint'?: string
  'allowed-tools'?: string[]
}

export interface Command {
  slug: string
  filename: string
  directory: string
  frontmatter: CommandFrontmatter
  body: string
  filePath: string
}

export interface Settings {
  hooks?: Record<string, unknown[]>
  enabledPlugins?: Record<string, boolean>
  statusLine?: { type: string; command: string }
  alwaysThinkingEnabled?: boolean
  onboardingCompleted?: boolean
  guidanceSeen?: {
    agentDetail?: boolean
    explore?: boolean
    chat?: boolean
  }
  [key: string]: unknown
}

export type RelationshipType = 'spawns' | 'agent-frontmatter' | 'spawned-by'

export interface Relationship {
  sourceType: 'agent' | 'command' | 'skill' | 'plugin' | 'mcp'
  sourceSlug: string
  targetType: 'agent' | 'command' | 'skill' | 'plugin' | 'mcp'
  targetSlug: string
  type: RelationshipType
  evidence: string
}

export interface AgentPayload {
  frontmatter: AgentFrontmatter
  body: string
  directory?: string
}

export interface CommandPayload {
  frontmatter: CommandFrontmatter
  body: string
  directory?: string
}

export interface Plugin {
  id: string
  name: string
  marketplace: string
  description: string
  version: string
  enabled: boolean
  installedAt: string
  lastUpdated: string
  installPath: string
  skills: string[]
  author?: { name: string; email?: string }
}

export interface SkillFrontmatter {
  name: string
  description: string
  context?: string
  agent?: string
  [key: string]: unknown
}

export interface Skill {
  slug: string
  frontmatter: SkillFrontmatter
  body: string
  filePath: string
  source?: 'local' | 'github' | 'plugin'
  githubRepo?: string
  pluginName?: string
  mcpServer?: { name: string; scope: string }
  agents?: { name: string; slug: string }[]
}

export interface AgentSkill {
  slug: string
  frontmatter: SkillFrontmatter
  body: string
  filePath: string
  source: 'standalone' | 'plugin'
  pluginId?: string
  pluginName?: string
}

export interface SkillPayload {
  frontmatter: SkillFrontmatter
  body: string
}

// ── GitHub Imports ──────────────────────────────────

export interface ScannedSkill {
  slug: string
  name: string
  description: string
  category: string | null
  tags: string[]
  filePath: string
  hasSupporting: boolean
  conflict: boolean
}

export interface ScannedAgent {
  slug: string
  name: string
  description: string
  category: string | null
  filePath: string
  conflict: boolean
}

export interface SkillScanResult {
  owner: string
  repo: string
  branch: string
  targetPath: string
  skills: ScannedSkill[]
  totalSkills: number
  detectionMethod: 'frontmatter' | 'skills-index'
}

export interface AgentScanResult {
  owner: string
  repo: string
  branch: string
  targetPath: string
  agents: ScannedAgent[]
  totalAgents: number
  detectionMethod: 'frontmatter'
}

export interface GithubImport {
  owner: string
  repo: string
  url: string
  targetPath: string
  localPath: string
  importedAt: string
  lastChecked: string
  currentSha: string
  remoteSha: string
  selectedItems: string[]
  totalItems: number
}

export interface GithubImportsRegistry {
  imports: GithubImport[]
}

// ── Marketplace ─────────────────────────────────────

export interface AvailablePlugin {
  name: string
  description: string
  author?: { name: string; email?: string }
  skillCount: number
  commandCount: number
  installed: boolean
  marketplace: string
}

export interface MarketplaceSource {
  name: string
  sourceType: string
  sourceUrl: string
  lastUpdated: string
}

export interface MarketplaceData {
  marketplaces: Record<string, { plugins: AvailablePlugin[] }>
}

export interface PluginDetail extends Plugin {
  skillDetails: Skill[]
}

export interface SkillInvocation {
  skill: string
  args: string | null
}

export type WizardStep = 1 | 2 | 3

/** What a step is given when it runs. Missing means the workflow default, which is the incoming result. */
export type WorkflowInputMode = 'incoming' | 'prompt' | 'both' | 'instructions'

export type WorkflowReviewMode = 'human' | 'agent' | 'both'
export type ReviewVerdict = 'approved' | 'changes_requested' | 'pending'

export interface WorkflowStepReview {
  /** Mark this step as a formal review gate. */
  enabled: boolean
  /** Who approves this gate: human, agent (automated verdict), or both (agent reviews, then human signs off). */
  mode: WorkflowReviewMode
  /** Checklist criteria evaluated at this review gate. */
  criteria?: string[]
  /** Step ID to loop back to when changes are requested (e.g., an implementation step). */
  reworkTargetStepId?: string
  /** Max automated rework loops before pausing for human intervention. Defaults to 2. */
  maxReworkCycles?: number
}

export interface WorkflowJiraConfig {
  enabled: boolean
  /** MCP server name (e.g. "claude.ai Atlassian MCP" or a local Jira MCP). */
  mcpServer?: string
  /** Jira project key (e.g. VE, ENG). */
  projectKey?: string
  /** Default issue or epic key for this project. */
  defaultIssueKey?: string
  /** Require human confirmation before any Jira write/transition. */
  confirmWrites?: boolean
}

export interface ClaudeDesktopFolder {
  path: string
  name: string
  exists: boolean
}

export interface ClaudeDesktopProject {
  id: string
  name: string
  updatedAt?: string
  folders: ClaudeDesktopFolder[]
  links: Array<{ title: string; url: string }>
  memoryFiles: string[]
  instructionsPreview?: string
  source: 'space' | 'project'
}

export interface WorkflowProjectConfig {
  /** Target project directory path. */
  projectDir?: string
  /** Optional display name for the project. */
  projectName?: string
  /** Claude Desktop project id, when the workflow is bound to a Claude project. */
  claudeProjectId?: string
  /** Folders that belong to the selected Claude project. */
  projectFolders?: string[]
  /** Default git base branch (e.g. main, develop). */
  baseBranch?: string
  /** Command used to run automated tests (e.g. bun test). */
  testCommand?: string
  /** Command used to run lint/typecheck (e.g. bun run typecheck). */
  lintCommand?: string
  /** Jira MCP & skill configuration. */
  jira?: WorkflowJiraConfig
}

export interface WorkflowReviewPolicy {
  /** Default review mode for new review gates. */
  defaultMode?: WorkflowReviewMode
  /** Default max automated rework cycles before escalating to human review. */
  maxReworkCycles?: number
  /** Require explicit human sign-off before the final release/sync step if any review gate had issues. */
  strictGates?: boolean
}

export interface WorkflowStep {
  id: string
  agentSlug: string
  label: string
  /** Optional SDLC phase tag (e.g. intake, spec, architecture, implementation, review, security, qa, release). */
  phase?: string
  /** Canvas position. Missing on workflows saved before the graph editor. */
  position?: { x: number; y: number }
  /** Optional instructions sent to this agent ahead of its input. */
  prompt?: string
  /** Existing skill slugs loaded into this step's context. */
  skills?: string[]
  /** Overrides the workflow's default input. */
  input?: WorkflowInputMode
  /** Missing follows the workflow. `always` waits for review. `never` continues on its own. */
  pause?: 'always' | 'never'
  /** Missing stops the rest of the run. `continue` keeps going after a failure. */
  onFailure?: 'stop' | 'continue'
  /** `false` keeps the step on the canvas and skips it during a run. */
  enabled?: boolean
  /** Overrides the agent's model for this step. Short alias: opus, sonnet, or haiku. */
  model?: AgentModel
  /** Tool turns for this step. Missing uses 10. */
  maxTurns?: number
  /** Optional review gate configuration for this step. */
  review?: WorkflowStepReview
}

export interface WorkflowEdge {
  id: string
  source: string
  target: string
}

export interface Workflow {
  slug: string
  name: string
  description: string
  steps: WorkflowStep[]
  /** Missing means the steps still run in array order, linked one after another. */
  edges?: WorkflowEdge[]
  /** Missing pauses after every step so the run can be reviewed. */
  pauseBetweenSteps?: boolean
  /** What a step receives when it does not set its own input. Missing means incoming results. */
  defaultInput?: WorkflowInputMode
  /** Project-scoped settings (directory, branch, commands, Jira MCP). */
  projectConfig?: WorkflowProjectConfig
  /** Workflow-level review system policy. */
  reviewPolicy?: WorkflowReviewPolicy
  createdAt: string
  lastRunAt?: string
  filePath: string
}

export interface WorkflowPayload {
  name: string
  description: string
  steps: WorkflowStep[]
  edges?: WorkflowEdge[]
  pauseBetweenSteps?: boolean
  defaultInput?: WorkflowInputMode
  projectConfig?: WorkflowProjectConfig
  reviewPolicy?: WorkflowReviewPolicy
}

export interface StepReviewRecord {
  verdict: ReviewVerdict
  reviewer: 'agent' | 'human' | 'both'
  feedback?: string
  cycle: number
  reviewedAt?: number
}

export interface StepToolEvent {
  id?: string
  toolName: string
  input?: unknown
  result?: unknown
  isError?: boolean
  elapsed?: number
  timestamp: number
}

export interface StepLogEvent {
  timestamp: number
  type: 'info' | 'thinking' | 'tool_call' | 'tool_result' | 'review' | 'rework' | 'error'
  message: string
  detail?: string
}

export interface StepExecution {
  stepId: string
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped'
  input: string
  output: string
  thinking?: string
  error?: string
  startedAt?: number
  completedAt?: number
  sessionId?: string
  review?: StepReviewRecord
  reviewHistory?: readonly StepReviewRecord[]
  reworkCount?: number
  skills?: readonly string[]
  toolCalls?: readonly StepToolEvent[]
  logs?: readonly StepLogEvent[]
}

export type WorkflowRunStatus = 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'

export interface WorkflowRunStep extends StepExecution {
  label: string
  agentSlug: string
  phase?: string
  model?: AgentModel
  durationMs?: number
}

export interface WorkflowRun {
  id: string
  workflowSlug: string
  workflowName: string
  status: WorkflowRunStatus
  initialPrompt: string
  projectDir?: string
  jiraIssueKey?: string
  automationOverride?: WorkflowAutomationOverride
  startedAt: string
  completedAt?: string
  durationMs?: number
  notes?: string
  pinned?: boolean
  steps: WorkflowRunStep[]
}

export interface WorkflowRunSummary {
  id: string
  workflowSlug: string
  workflowName: string
  status: WorkflowRunStatus
  initialPrompt: string
  projectDir?: string
  jiraIssueKey?: string
  startedAt: string
  completedAt?: string
  durationMs?: number
  notes?: string
  pinned?: boolean
  attention?: boolean
  stepCounts: {
    total: number
    completed: number
    failed: number
    skipped: number
    running: number
    pending: number
  }
  reviewSummary: {
    approved: number
    changesRequested: number
  }
  totalToolCalls: number
  totalReworks: number
}

export type WorkflowAutomationOverride = 'workflow' | 'step-by-step' | 'auto-except-gates'

export interface WorkflowRunOptions {
  projectDir?: string
  projectName?: string
  claudeProjectId?: string
  projectFolders?: string[]
  jiraIssueKey?: string
  automationOverride?: WorkflowAutomationOverride
  startAtStepId?: string
}

export interface WorkflowPreflightIssue {
  severity: 'error' | 'warning'
  message: string
  stepId?: string
}

export interface JiraMcpServerInfo {
  name: string
  source: 'global' | 'project' | 'claude-remote' | 'plugin'
  url?: string
  status: 'connected' | 'needs-auth' | 'configured' | 'error'
}

export interface JiraMcpStatus {
  available: boolean
  preferredMcpServer: string | null
  servers: JiraMcpServerInfo[]
  hasNpiJiraSkill: boolean
  hasJiraCliConfig: boolean
}

// ── Output Styles ─────────────────────────────────────

export interface OutputStyle {
  id: string
  name: string
  description?: string
  keepCodingInstructions?: boolean
  content: string
  scope: 'global' | 'project'
  path: string
}

export interface OutputStylePayload {
  id: string
  name: string
  description?: string
  keepCodingInstructions?: boolean
  content: string
  scope: 'global' | 'project'
  oldId?: string
  workingDir?: string
}

// ── Chat ──────────────────────────────────────────

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  thinking?: string
  timestamp: number
  toolCalls?: Array<{ id: string; toolName: string; input: any }>
  toolResults?: Array<{ id: string; toolName: string; result: any; isError?: boolean }>
}

export type StreamActivity =
  | { type: 'thinking' }
  | { type: 'tool'; name: string; elapsed: number }
  | { type: 'writing' }
  | null

// ── History ───────────────────────────────────────

export interface ToolCallRecord {
  toolName: string
  elapsed: number
  timestamp: number
}

export interface ConversationSession {
  id: string
  agentSlug: string
  messages: ChatMessage[]
  toolCalls: ToolCallRecord[]
  tokenUsage: { input: number; output: number }
  duration: number
  createdAt: string
}

export interface ConversationSummary {
  id: string
  agentSlug: string
  messageCount: number
  firstUserMessage: string
  createdAt: string
}

// ── CLI Terminal ──────────────────────────────────

export interface CliSession {
  id: string
  agentSlug?: string
  workingDir: string
  shell: string
  status: 'active' | 'idle' | 'terminated'
  createdAt: string
  lastActivity: string
  tokenUsage?: TokenUsage
  cost?: number
}

export interface TokenUsage {
  input: number
  output: number
  cached: number
  cacheCreation?: number
}

export interface CostBreakdown {
  total: number
  input: number
  output: number
  cached: number
}

export interface FileChange {
  path: string
  type: 'created' | 'modified' | 'deleted'
  timestamp: string
  size?: number
  diff?: string
}

export interface ToolCall {
  toolName: string
  timestamp: string
  elapsed?: number
  args?: any
  result?: any
  status: 'running' | 'success' | 'error'
}

export interface ContextMetrics {
  tokens: TokenUsage
  cost: CostBreakdown
  contextWindow: {
    used: number
    total: number
    percentage: number
  }
  files: {
    created: FileChange[]
    modified: FileChange[]
    deleted: FileChange[]
  }
  tools: ToolCall[]
}

export interface CliSettings {
  defaultShell: string
  fontSize: number
  fontFamily: string
  cursorStyle: 'block' | 'underline' | 'bar'
  scrollback: number
  autoSave: boolean
}

// WebSocket message types
export type CliWebSocketMessage =
  | { type: 'execute'; sessionId?: string; agentSlug?: string; workingDir?: string; cols?: number; rows?: number }
  | { type: 'input'; sessionId: string; data: string }
  | { type: 'resize'; sessionId: string; cols: number; rows: number }
  | { type: 'kill'; sessionId: string }

export type CliWebSocketEvent =
  | { type: 'session'; sessionId: string }
  | { type: 'output'; data: string }
  | { type: 'context_update'; metrics: ContextMetrics }
  | { type: 'token_update'; tokens: Partial<TokenUsage> }
  | { type: 'file_change'; change: FileChange }
  | { type: 'tool_call'; tool: ToolCall }
  | { type: 'error'; error: string }
  | { type: 'exit'; exitCode: number }

// ── Claude Code Chat ──────────────────────────────────

export type NormalizedMessageKind =
  | 'text'
  | 'tool_use'
  | 'tool_result'
  | 'thinking'
  | 'stream_delta'
  | 'stream_end'
  | 'complete'
  | 'error'
  | 'status'
  | 'session_created'
  // Chat v2 message kinds
  | 'permission_request'
  | 'permission_cancelled'
  | 'interactive_prompt'
  | 'task_notification'

export interface NormalizedMessage {
  kind: NormalizedMessageKind
  id: string
  sessionId: string
  timestamp: string
  role?: 'user' | 'assistant'
  content?: string
  toolName?: string
  toolInput?: any
  toolResult?: any
  isError?: boolean
  exitCode?: number
  stopReason?: string
  metadata?: Record<string, any>
  // Chat v2 extensions
  provider?: string
  images?: string[]
  toolId?: string
  canInterrupt?: boolean
  tokenBudget?: TokenBudget
  requestId?: string
  newSessionId?: string
  summary?: string
  resolvedDecision?: 'allow' | 'deny'
  resolvedAnswer?: string
}

// ── Chat v2 Types ──────────────────────────────────────

export type PermissionMode = 'default' | 'skip' | 'acceptEdits' | 'plan' | 'bypassPermissions'

export interface PendingPermission {
  id: string
  toolName: string
  toolInput: any
  sessionId: string
  receivedAt: string
  expiresAt: string
  message?: string
}

export interface TokenBudget {
  maxTokens?: number
  usedTokens?: number
  warningThreshold?: number
}

export interface Project {
  id: string
  name: string
  path: string
  sessionsCount: number
  lastActivity: string
  isStarred: boolean
}

export interface DisplayChatMessage {
  id: string
  kind: NormalizedMessageKind
  role?: 'user' | 'assistant'
  content?: string
  timestamp: string
  toolName?: string
  toolInput?: any
  toolResult?: any
  isError?: boolean
  thinking?: string
  images?: string[]
  requestId?: string
  permissionRequest?: PendingPermission
  taskProgress?: TaskProgress
  interactivePrompt?: InteractivePrompt
  isStreaming?: boolean
  resolvedDecision?: 'allow' | 'deny'
  resolvedAnswer?: string
}

export interface TaskProgress {
  id: string
  label: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  progress?: number
  message?: string
}

export interface InteractivePrompt {
  id: string
  question: string
  options?: string[]
  placeholder?: string
  multiline?: boolean
}

export interface ChatSession {
  id: string
  agentSlug?: string
  workingDir?: string
  messages: NormalizedMessage[]
  createdAt: string
  lastActivity: string
  status: 'active' | 'completed' | 'error'
  tokenUsage?: TokenUsage
  messageCount: number
}

export interface ChatSessionSummary {
  id: string
  agentSlug?: string
  messageCount: number
  firstUserMessage: string
  lastActivity: string
  createdAt: string
  status: 'active' | 'completed' | 'error'
}

// WebSocket message types for Chat
export type ChatWebSocketMessage =
  | { type: 'start'; message: string; sessionId?: string; agentSlug?: string; workingDir?: string }
  | { type: 'abort'; sessionId: string }

export type ChatWebSocketEvent =
  | NormalizedMessage
  | { type: 'connected'; sessionId?: string }
  | { type: 'disconnected' }

// ── Chat v2 WebSocket Types ──────────────────────────────────

export type ChatV2WebSocketMessage =
  | {
      type: 'start'
      message: string
      sessionId?: string
      agentSlug?: string
      workingDir?: string
      provider?: string
      permissionMode?: PermissionMode
      model?: string
      effort?: EffortLevel
      outputStyleId?: string
      images?: string[]
    }
  | { type: 'abort'; sessionId: string }
  | { type: 'permission_response'; permissionId: string; decision: 'allow' | 'deny'; remember?: boolean; updatedInput?: any }
  | { type: 'interactive_response'; promptId: string; value: string }

export type ChatV2WebSocketEvent =
  | NormalizedMessage
  | { type: 'connected'; sessionId?: string }
  | { type: 'disconnected' }
  | { type: 'permission_expired'; permissionId: string }

// ── Effort Level ────────────────────────────────────────

export type EffortLevel = 'low' | 'medium' | 'high' | 'max'

// ── Provider Types ──────────────────────────────────────

export interface ProviderQueryOptions {
  prompt: string
  sessionId?: string
  agentSlug?: string
  agentInstructions?: string
  workingDir?: string
  model?: string
  permissionMode?: PermissionMode
  effort?: EffortLevel
  outputStyleId?: string
  images?: string[]
}

export interface ProviderFetchOptions {
  limit?: number
  offset?: number
  projectName?: string
  projectPath?: string
}

export interface ProviderFetchResult {
  messages: NormalizedMessage[]
  total: number
  hasMore: boolean
  tokenUsage?: TokenUsage
}
