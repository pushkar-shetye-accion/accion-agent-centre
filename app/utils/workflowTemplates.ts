import type {
  AgentModel,
  WorkflowInputMode,
  WorkflowProjectConfig,
  WorkflowReviewMode,
  WorkflowReviewPolicy,
} from '~/types'
import { MODEL } from '~/utils/models'

export interface WorkflowTemplateStep {
  /** Local key inside the template for linking edges and rework targets. */
  key?: string
  /** Existing installed agent slug to prefer if available. */
  agentSlug?: string
  /** Fallback agent template id from `agentTemplates`. */
  agentTemplateId?: string
  label: string
  phase?: string
  prompt?: string
  skills?: string[]
  input?: WorkflowInputMode
  pause?: 'always' | 'never'
  onFailure?: 'stop' | 'continue'
  enabled?: boolean
  model?: AgentModel
  maxTurns?: number
  position?: { x: number; y: number }
  review?: {
    enabled: boolean
    mode: WorkflowReviewMode
    criteria?: string[]
    reworkTargetKey?: string
    maxReworkCycles?: number
  }
}

export interface WorkflowTemplate {
  id: string
  name: string
  description: string
  icon: string
  pauseBetweenSteps?: boolean
  defaultInput?: WorkflowInputMode
  projectConfig?: WorkflowProjectConfig
  reviewPolicy?: WorkflowReviewPolicy
  steps: WorkflowTemplateStep[]
  /** Optional graph links by step key. Missing edges fall back to a sequential chain. */
  edges?: Array<{ sourceKey: string; targetKey: string }>
}

export const workflowTemplates: WorkflowTemplate[] = [
  {
    id: 'full-sdlc-pipeline',
    name: 'Full SDLC Pipeline',
    description: 'End-to-end multi-agent SDLC from Jira intake and PRD to architecture, TDD build, dual-axis code review, AppSec audit, QA verification, and Jira/PR sync.',
    icon: 'i-lucide-layers',
    pauseBetweenSteps: false,
    defaultInput: 'incoming',
    projectConfig: {
      baseBranch: 'main',
      testCommand: 'bun test',
      lintCommand: 'bun run typecheck',
      jira: {
        enabled: true,
        mcpServer: 'claude.ai Atlassian MCP',
        confirmWrites: true,
      },
    },
    reviewPolicy: {
      defaultMode: 'both',
      maxReworkCycles: 2,
      strictGates: true,
    },
    steps: [
      {
        key: 'intake',
        agentSlug: 'project-management-jira-workflow-steward',
        agentTemplateId: 'code-reviewer',
        label: 'Jira Intake & Triage',
        phase: 'intake',
        skills: ['npi-jira-skill'],
        input: 'prompt',
        pause: 'never',
        model: MODEL.SONNET,
        maxTurns: 12,
        position: { x: 32, y: 48 },
        prompt: 'Fetch and inspect the Jira ticket (using the connected Atlassian/Jira MCP server first, falling back to npi-jira-skill if needed) or parse the user request. Produce a concise Jira Delivery Packet: ticket hyperlink/summary, acceptance criteria from Jira, change classification (feature/bugfix/hotfix), proposed branch name, and atomic commit plan. Do NOT mutate Jira in this step.',
      },
      {
        key: 'spec',
        agentSlug: 'product-manager',
        agentTemplateId: 'writing-assistant',
        label: 'Requirements & PRD',
        phase: 'spec',
        skills: ['brainstorming'],
        input: 'both',
        pause: 'always',
        model: MODEL.SONNET,
        maxTurns: 10,
        position: { x: 256, y: 48 },
        prompt: 'Convert the Jira Delivery Packet and existing codebase context into a crisp, build-ready PRD/spec: problem statement, user stories, numbered testable acceptance criteria, explicit non-goals, and edge cases. Keep it concise and grounded in the real codebase.',
        review: {
          enabled: true,
          mode: 'human',
          criteria: [
            'User stories and acceptance criteria match the Jira ticket',
            'Scope boundaries and non-goals are explicit',
            'Edge cases and verification criteria are clear',
          ],
          maxReworkCycles: 2,
        },
      },
      {
        key: 'architecture',
        agentSlug: 'engineering-software-architect',
        agentTemplateId: 'code-reviewer',
        label: 'Architecture & Tech Plan',
        phase: 'architecture',
        skills: ['codebase-design', 'writing-plans'],
        input: 'both',
        pause: 'always',
        model: MODEL.OPUS,
        maxTurns: 15,
        position: { x: 480, y: 48 },
        prompt: 'Inspect the target project codebase and design a clean technical architecture and step-by-step implementation plan for the approved spec. Identify deep modules, public seams, exact files to create/modify, data contracts, test seams, and migration/rollback risks. Do NOT edit production code yet.',
        review: {
          enabled: true,
          mode: 'human',
          reworkTargetKey: 'spec',
          criteria: [
            'Architecture fits existing project patterns and deep-module seams',
            'Exact files, interfaces, and test seams are specified',
            'Trade-offs, risks, and rollback strategy are explicit',
          ],
          maxReworkCycles: 2,
        },
      },
      {
        key: 'backend-impl',
        agentSlug: 'engineering-backend-architect',
        agentTemplateId: 'debug-helper',
        label: 'Backend & Core Build',
        phase: 'implementation',
        skills: ['tdd', 'git-guardrails-claude-code'],
        input: 'both',
        pause: 'never',
        model: MODEL.SONNET,
        maxTurns: 30,
        position: { x: 704, y: 0 },
        prompt: 'Implement the backend, API, data layer, and core logic from the approved technical plan using vertical-slice TDD. Work in parallel with the frontend branch against the architecture contracts. Run the project test and lint/typecheck commands to verify your changes. Do not push or run destructive git commands. Summarize changed files and test output.',
      },
      {
        key: 'frontend-impl',
        agentSlug: 'engineering-frontend-developer',
        agentTemplateId: 'debug-helper',
        label: 'Frontend & UI Build',
        phase: 'implementation',
        skills: ['design-an-interface', 'tdd'],
        input: 'both',
        pause: 'never',
        model: MODEL.SONNET,
        maxTurns: 30,
        position: { x: 704, y: 132 },
        prompt: 'Implement the UI components, pages, and frontend integration from the approved plan (or report "No frontend changes required" if this task is backend-only). Work in parallel with the backend branch against the architecture contracts. Preserve the project design system and run typecheck/tests. Summarize changed files and verification results.',
      },
      {
        key: 'code-review',
        agentSlug: 'engineering-code-reviewer',
        agentTemplateId: 'code-reviewer',
        label: 'Code & Spec Review',
        phase: 'review',
        skills: ['review', 'requesting-code-review'],
        input: 'both',
        pause: 'never',
        model: MODEL.OPUS,
        maxTurns: 15,
        position: { x: 928, y: 64 },
        prompt: 'Run a two-axis review of the current git diff against the base branch: (1) Standards — conformance to repo conventions, type safety, maintainability; (2) Spec — completeness against every acceptance criterion with no scope creep. Report findings under ## Standards and ## Spec.',
        review: {
          enabled: true,
          mode: 'both',
          reworkTargetKey: 'backend-impl',
          criteria: [
            'Code conforms to repository coding standards and type checks pass',
            'Every acceptance criterion from the spec/Jira ticket is satisfied',
            'No unintended scope creep, dead code, or regressions in the diff',
          ],
          maxReworkCycles: 2,
        },
      },
      {
        key: 'security-review',
        agentSlug: 'security-appsec-engineer',
        agentTemplateId: 'code-reviewer',
        label: 'Security & AppSec Audit',
        phase: 'security',
        skills: ['review'],
        input: 'both',
        pause: 'never',
        model: MODEL.SONNET,
        maxTurns: 15,
        position: { x: 256, y: 264 },
        prompt: 'Audit the git diff for application security risks: hardcoded secrets/credentials, auth & authorization checks, injection/XSS/SSRF/path traversal, unsafe deserialization, and error/log leakage. Cite exact file paths and lines for any finding.',
        review: {
          enabled: true,
          mode: 'agent',
          reworkTargetKey: 'backend-impl',
          criteria: [
            'No hardcoded secrets, API tokens, or PII leakage in code or logs',
            'Authentication, authorization, and input validation are enforced',
            'No high/critical OWASP vulnerabilities introduced',
          ],
          maxReworkCycles: 2,
        },
      },
      {
        key: 'qa-verify',
        agentSlug: 'testing-reality-checker',
        agentTemplateId: 'debug-helper',
        label: 'QA & Evidence Gate',
        phase: 'qa',
        skills: ['verification-before-completion', 'qa'],
        input: 'both',
        pause: 'never',
        model: MODEL.SONNET,
        maxTurns: 25,
        position: { x: 480, y: 264 },
        prompt: 'Execute the configured test and lint/typecheck commands, verify each acceptance criterion against actual runtime/command evidence, and check edge cases. Default to CHANGES_REQUESTED unless every check is backed by real command output.',
        review: {
          enabled: true,
          mode: 'both',
          reworkTargetKey: 'backend-impl',
          criteria: [
            'Configured test suite executed and passed with captured evidence',
            'Lint / typecheck command passed cleanly',
            'All acceptance criteria verified end-to-end with no untested claims',
          ],
          maxReworkCycles: 2,
        },
      },
      {
        key: 'release-jira',
        agentSlug: 'engineering-devops-automator',
        agentTemplateId: 'documentation-writer',
        label: 'PR, Docs & Jira Sync',
        phase: 'release',
        skills: ['finishing-a-development-branch', 'npi-jira-skill'],
        input: 'both',
        pause: 'always',
        model: MODEL.SONNET,
        maxTurns: 15,
        position: { x: 704, y: 264 },
        prompt: 'Prepare the final delivery package: (1) Jira-linked PR title & structured PR description with test evidence and rollback plan; (2) any concise doc/changelog updates; (3) exact proposed Jira comment and status transition to execute via Atlassian/Jira MCP (or npi-jira-skill). Respect write safety: present proposed Jira updates and git push commands for human confirmation before executing them.',
        review: {
          enabled: true,
          mode: 'human',
          criteria: [
            'PR description includes Jira link, summary, test evidence, and rollback plan',
            'Proposed Jira comment/transition is reviewed and approved before syncing',
            'Branch is clean and ready for push/PR creation',
          ],
          maxReworkCycles: 1,
        },
      },
    ],
    edges: [
      { sourceKey: 'intake', targetKey: 'spec' },
      { sourceKey: 'spec', targetKey: 'architecture' },
      { sourceKey: 'architecture', targetKey: 'backend-impl' },
      { sourceKey: 'architecture', targetKey: 'frontend-impl' },
      { sourceKey: 'backend-impl', targetKey: 'code-review' },
      { sourceKey: 'frontend-impl', targetKey: 'code-review' },
      { sourceKey: 'code-review', targetKey: 'security-review' },
      { sourceKey: 'security-review', targetKey: 'qa-verify' },
      { sourceKey: 'qa-verify', targetKey: 'release-jira' },
    ],
  },
  {
    id: 'code-review-pipeline',
    name: 'Code Review Pipeline',
    description: 'Review code changes then update documentation.',
    icon: 'i-lucide-scan-eye',
    steps: [
      { agentTemplateId: 'code-reviewer', label: 'Review Code', skills: ['review'] },
      { agentTemplateId: 'documentation-writer', label: 'Update Docs' },
    ],
  },
  {
    id: 'content-creation',
    name: 'Content Creation',
    description: 'Research a topic then write about it.',
    icon: 'i-lucide-pen-line',
    steps: [
      { agentTemplateId: 'research-assistant', label: 'Research' },
      { agentTemplateId: 'writing-assistant', label: 'Write' },
    ],
  },
  {
    id: 'email-workflow',
    name: 'Email Workflow',
    description: 'Draft content then format as a professional email.',
    icon: 'i-lucide-mail',
    steps: [
      { agentTemplateId: 'writing-assistant', label: 'Draft Content' },
      { agentTemplateId: 'email-drafter', label: 'Format Email' },
    ],
  },
]
