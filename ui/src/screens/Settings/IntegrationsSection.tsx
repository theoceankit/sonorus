import { useState, type ReactNode } from 'react'
import { useMcp, useReplaceMcpKey, useSetMcpEnabled } from '../../api/queries'
import { Button } from '../../components/Button/Button'
import { FieldRow } from '../../components/FieldRow/FieldRow'
import { IconButton } from '../../components/IconButton/IconButton'
import { Inline } from '../../components/Inline/Inline'
import { Reveal } from '../../components/Reveal/Reveal'
import { SectionCard } from '../../components/SectionCard/SectionCard'
import { toast } from '../../components/Toast/toast-store'
import { Toggle } from '../../components/Toggle/Toggle'
import { CalendarsCard } from './CalendarsCard'
import { ConfirmDialog } from './ConfirmDialog'
import styles from './Settings.module.css'

const SWITCH = 'Let AI agents use Sonorus'
// The backend listens on this port only (electron/backend.js).
const MCP_ADDRESS = 'http://127.0.0.1:8000/mcp'
// The header goes last: it takes every word after it.
const connectCommand = (key: string) => `claude mcp add --transport http --scope user sonorus ${MCP_ADDRESS} --header "Authorization: Bearer ${key}"`
// claude mcp add changes nothing while an entry of the name is there.
const DISCONNECT_COMMAND = 'claude mcp remove --scope user sonorus'
// The key is not for eyes on a shared screen: only Copy gives it.
const HIDDEN_KEY = '••••••••••••'

const REPLACE_KEY = {
  title: 'Replace the key?',
  body: 'Agents connected with the old key are refused at once, until you connect them again with the new one.',
  confirmLabel: 'Replace',
}

async function copy(text: string) {
  try {
    await window.electronAPI.writeClipboard(text)
    toast({ message: 'Copied' })
  } catch {
    toast({ message: 'Copy failed', type: 'error' })
  }
}

// value: what Copy takes, null until the backend gave it; shown: what is on the screen.
function CopyRow({ label, value, shown = value ?? '', what, children }: {
  label: string; value: string | null; shown?: string; what: string; children?: ReactNode
}) {
  return (
    <FieldRow label={label} stacked>
      <Inline gap={2} className={styles.stretch}>
        <code className={styles.connectValue}>{shown}</code>
        <IconButton icon="copy" label={`Copy the ${what}`} disabled={value === null} onClick={() => { if (value !== null) void copy(value) }} />
        {children}
      </Inline>
    </FieldRow>
  )
}

// The MCP server of the backend (app/mcp/): off until switched on here, then agents on
// this machine that send its key reach it at MCP_ADDRESS while Sonorus runs.
export function IntegrationsSection() {
  const { data: mcp } = useMcp()
  const enabled = mcp?.enabled
  const key = mcp?.key ?? null
  const { mutate, isPending, variables } = useSetMcpEnabled()
  const on = isPending ? !!variables : !!enabled
  const change = (next: boolean) => mutate(next, {
    onError: error => toast({
      message: `Could not turn ${next ? 'on' : 'off'} the MCP server: ${(error as Error).message}`,
      type: 'error',
    }),
  })
  const { mutateAsync: replaceKey } = useReplaceMcpKey()
  const [replacing, setReplacing] = useState(false)
  const replace = async () => {
    try {
      await replaceKey()
      toast({ message: 'Key replaced' })
    } catch (error) {
      toast({ message: `Could not replace the key: ${(error as Error).message}`, type: 'error' })
    }
  }
  return (
    <>
      <SectionCard title="MCP server">
        <FieldRow
          label={SWITCH}
          hint="Agents such as Claude Code read your recordings, transcripts and notes, and may send what they read to their provider. Works while Sonorus is running, also in the tray."
        >
          <Toggle label={SWITCH} checked={on} disabled={enabled === undefined} onChange={change} />
        </FieldRow>
      </SectionCard>
      <Reveal open={on}>
        <SectionCard title="Connect Claude Code" description="Run the command in a terminal once. Claude Code then reaches Sonorus in every project.">
          <CopyRow label="Address" value={MCP_ADDRESS} what="address" />
          <CopyRow label="Key" value={key} shown={HIDDEN_KEY} what="key">
            <Button size="small" disabled={key === null} onClick={() => setReplacing(true)}>Replace</Button>
          </CopyRow>
          <CopyRow label="Connected before? Run this first" value={DISCONNECT_COMMAND} what="command that disconnects" />
          <CopyRow label="Command" value={key && connectCommand(key)} shown={connectCommand(HIDDEN_KEY)} what="command" />
        </SectionCard>
      </Reveal>
      <ConfirmDialog prompt={REPLACE_KEY} open={replacing} onConfirm={replace} onClose={() => setReplacing(false)} />
      <CalendarsCard />
    </>
  )
}
