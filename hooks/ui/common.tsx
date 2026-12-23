// Components the tabs share. Components never receive `$` (the validator refuses `$` in props):
// they get data, the element kit and ready-made handlers from the container that draws them.
import type { Notice, PaneUi } from '../../types'
import { MENU_GROUND, RULE, TINT, TONE } from '../constants'
import { menuWidth, plainOnTerminal, shortcut, svg } from '../helpers/view'
import type { Kit, OnPress } from '../types'

export type TabActions = { showChanges: OnPress; showGraph: OnPress; showHooks: OnPress; showHarness: OnPress }

// The top bar: the four tabs on the left, wrapping onto a second line when they don't fit, and the tab's own
// buttons on the right, on the first line (FR-PANE-2, FR-PANE-4).
export function TopBar(props: { kit: Kit; tab: PaneUi['tab']; actions: TabActions; children?: JSX.Children }) {
  const { Box } = props.kit
  const { tab, actions } = props

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="flex-start" gap="sm">
      <Box flexDirection="row" flexWrap="wrap" flexShrink={1} gap="xs" alignItems="center">
        <Tab kit={props.kit} id="changes" label="Source Control" isCurrent={tab === 'changes'} onPress={actions.showChanges} />
        <Tab kit={props.kit} id="graph" label="Graph" isCurrent={tab === 'graph'} onPress={actions.showGraph} />
        <Tab kit={props.kit} id="hooks" label="Git hooks" isCurrent={tab === 'hooks'} onPress={actions.showHooks} />
        <Tab kit={props.kit} id="harness" label="Harness" isCurrent={tab === 'harness'} onPress={actions.showHarness} />
      </Box>
      <Box flexDirection="row" flexShrink={0} gap="xs" alignItems="center">
        {props.children}
      </Box>
    </Box>
  )
}

function Tab(props: { kit: Kit; id: string; label: string; isCurrent: boolean; onPress: OnPress }) {
  const { Text, Button } = props.kit
  if (!props.isCurrent) return <Button key={`tab-${props.id}`} label={props.label} plain dimColor onPress={props.onPress} />

  return (
    <Text weight="semibold" backgroundColor={props.kit.isDesktop ? TINT.neutral : undefined}>
      {props.kit.isDesktop ? ` ${props.label} ` : props.label}
    </Text>
  )
}

// The status line: the running action in the accent colour, else the last result with ✕ to dismiss it.
// A result is a green ✓ and the message dimmed; a refusal or failure is the message in amber (FR-PANE-5).
// A hook's failure offers Details, which opens the Git hooks tab, where `onDetails` is given (FR-HOOK-7).
export function Toast(props: { kit: Kit; busy: string | null; notice: Notice | null; onDismiss: OnPress; onDetails?: OnPress }) {
  const { Box, Text, Button } = props.kit
  if (props.busy) {
    return (
      <Text size="footnote" color="suggestion">
        {props.busy}
      </Text>
    )
  }
  if (!props.notice) return null

  const isOk = props.notice.kind === 'ok'

  return (
    <Box flexDirection="row" gap="sm" alignItems="flex-start">
      {isOk && (
        <Text size="footnote" color="success">
          ✓
        </Text>
      )}
      <Box flexGrow={1} flexShrink={1}>
        <Text size="footnote" color={isOk ? undefined : 'warning'} dimColor={isOk}>
          {props.notice.text}
        </Text>
      </Box>
      {props.notice.link === 'hooks' && props.onDetails && (
        <Button key="notice-details" label="Details" plain={plainOnTerminal(props.kit)} onPress={props.onDetails} />
      )}
      <Button key="dismiss" label="✕" plain={plainOnTerminal(props.kit)} onPress={props.onDismiss} />
    </Box>
  )
}

// A question in an amber-bordered card, the words in the text colour, Cancel (or `cancelLabel`) then the action on
// the right (BR-1).
export function ConfirmCard(props: {
  kit: Kit
  text: string
  confirmKey: string
  cancelKey: string
  confirmLabel: string
  cancelLabel?: string
  onConfirm: OnPress
  onCancel: OnPress
}) {
  const { Box, Text, Button } = props.kit

  return (
    <Box flexDirection="column" gap="sm" borderStyle="round" borderColor="warning" paddingX={1}>
      <Text>{props.text}</Text>
      <Box flexDirection="row" gap="sm" justifyContent="flex-end">
        <Button key={props.cancelKey} label={props.cancelLabel ?? 'Cancel'} onPress={props.onCancel} />
        <Button key={props.confirmKey} label={props.confirmLabel} variant="primary" onPress={props.onConfirm} />
      </Box>
    </Box>
  )
}

// One command in a dropdown: dimmed when it cannot run, and then pressing it says why (FR-MENU-3).
export type MenuEntry = { id: string; label: string; hotkey?: string; isBlocked?: boolean; onPress: OnPress }

type MenuCardProps = { kit: Kit; groups: MenuEntry[][]; isWide?: boolean; isFloating?: boolean }

// A dropdown's card: a rounded frame holding its groups of commands, in the flow under the button that opened it or
// floating over the content (FR-MENU-1). On desktop a rule parts the groups; it is cut at the card's edge, so a
// card that does not span its area takes a set width. On the terminal a blank row parts them. Floating, the card
// leaves the flow and covers what is under it: the engine paints a floating Box over what comes before it, so it
// must be the last child of the Box it is placed against, and it needs a solid ground (OPEN-9).
export function MenuCard(props: MenuCardProps) {
  const { Box } = props.kit
  const { isDesktop } = props.kit
  const width = menuWidth(props.groups.flat().map(entry => entry.label))
  const groups = props.groups.flatMap((group, index) => [
    ...(isDesktop && index > 0 ? [<MenuRule kit={props.kit} width={width} />] : []),
    <Box flexDirection="column">
      {group.map(entry => (
        <MenuButton kit={props.kit} entry={entry} />
      ))}
    </Box>,
  ])

  if (props.isFloating) {
    return (
      <Box
        key="floating-menu"
        position="absolute"
        top={0}
        right={0}
        width={width}
        flexDirection="column"
        gap="xs"
        borderStyle="round"
        borderDimColor
        backgroundColor={MENU_GROUND}
        paddingX={1}
        paddingY="xs"
      >
        {groups}
      </Box>
    )
  }

  return (
    <Box
      width={isDesktop && !props.isWide ? width : undefined}
      flexDirection="column"
      gap={isDesktop ? 'xs' : 'md'}
      borderStyle="round"
      borderDimColor
      paddingX={1}
      paddingY={isDesktop ? 'xs' : undefined}
      alignSelf={props.isWide ? undefined : 'flex-end'}
    >
      {groups}
    </Box>
  )
}

// The line between two groups on desktop: a dim rule cut at the card's edge (a Box has no one-sided border).
function MenuRule(props: { kit: Kit; width: number }) {
  const { Box, Text } = props.kit

  return (
    <Box overflow="hidden">
      <Text mono dimColor wrap="clip">
        {RULE.repeat(props.width * 2)}
      </Text>
    </Box>
  )
}

// A command: the app's plain button, as wide as its label. Its hover cannot be stretched to the row: a label
// padded to the row's width is cut by the app with an ellipsis (OPEN-16).
function MenuButton(props: { kit: Kit; entry: MenuEntry }) {
  const { Button } = props.kit
  const { entry } = props

  return (
    <Button
      key={entry.id}
      label={entry.label}
      plain
      hotkey={entry.hotkey ? shortcut(props.kit, entry.hotkey) : undefined}
      dimColor={entry.isBlocked === true}
      onPress={entry.onPress}
    />
  )
}

// One of the design's line icons where the surface draws SVG; nothing elsewhere, the text beside it says enough.
export function Icon(props: { kit: Kit; paths: string; alt: string; tone?: string; size?: number }) {
  const { Svg } = props.kit
  const size = props.size ?? 14
  if (!Svg) return null

  return <Svg source={svg(props.paths, props.tone ?? TONE.muted, size)} alt={props.alt} width={size} height={size} />
}

// Row actions: shown on hover where the pointer is reported (desktop), always on the terminal (NFR-4).
export function HoverActions(props: { kit: Kit; children?: JSX.Children }) {
  const { Box } = props.kit
  const { isDesktop } = props.kit

  return (
    <Box
      flexDirection="row"
      gap="xs"
      flexShrink={0}
      display={isDesktop ? 'none' : 'flex'}
      hover={isDesktop ? { display: 'flex' } : undefined}
    >
      {props.children}
    </Box>
  )
}

// A count in a small pill: a translucent ground on desktop, dim text on the terminal.
export function CountPill(props: { kit: Kit; count: number }) {
  const { Text } = props.kit

  return props.kit.isDesktop ? (
    <Text size="caption" tabular backgroundColor={TINT.neutral}>{` ${props.count} `}</Text>
  ) : (
    <Text dimColor>{String(props.count)}</Text>
  )
}
