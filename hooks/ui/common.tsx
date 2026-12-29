// Components the tabs share. Components never receive `$` (the validator refuses `$` in props):
// they get data, the element kit and ready-made handlers from the container that draws them.
import type { BoxHoverProps } from 'claude-code'

import type { Notice, PaneUi } from '../../types'
import {
  BUTTON,
  BUTTON_ICON,
  DIM_OPACITY,
  DROPDOWN,
  FIELD_GROUND,
  GAP,
  ICON,
  ICON_BUTTON,
  MENU_CELLS,
  PRIMARY,
  ROUNDED,
  ROW_HEIGHT,
  RULE,
  TINT,
  TONE,
  type ButtonIcon,
  type Ink,
} from '../constants'
import { middleCut } from '../helpers/text'
import { liveSize, liveSvg, menuWidth, plainOnTerminal, shortcut, svg } from '../helpers/view'
import type { Kit, OnPress } from '../types'

export type TabActions = {
  showChanges: OnPress
  showCheckpoints: OnPress
  showGraph: OnPress
  // Null while there is nothing on the Conflicts tab, which then has no place in the bar (FR-RES-1).
  showConflicts: OnPress | null
  showHooks: OnPress
  showHarness: OnPress
  showPulls: OnPress
}

// The top bar: the tabs on the left, wrapping onto more lines when they don't fit, and the tab's own
// buttons on the right, on the first line (FR-PANE-2, FR-PANE-4).
export function TopBar(props: { kit: Kit; tab: PaneUi['tab']; actions: TabActions; children?: JSX.Children }) {
  const { Box } = props.kit
  const { tab, actions } = props

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="flex-start" gap="sm">
      <Box flexDirection="row" flexWrap="wrap" flexShrink={1} gap="xs" alignItems="center">
        <Tab kit={props.kit} id="changes" label="Source Control" isCurrent={tab === 'changes'} onPress={actions.showChanges} />
        <Tab
          kit={props.kit}
          id="checkpoints"
          label="Checkpoints"
          isCurrent={tab === 'checkpoints'}
          onPress={actions.showCheckpoints}
        />
        <Tab kit={props.kit} id="graph" label="Graph" isCurrent={tab === 'graph'} onPress={actions.showGraph} />
        {actions.showConflicts && (
          <Tab kit={props.kit} id="conflicts" label="Conflicts" isCurrent={tab === 'conflicts'} onPress={actions.showConflicts} />
        )}
        <Tab kit={props.kit} id="hooks" label="Git hooks" isCurrent={tab === 'hooks'} onPress={actions.showHooks} />
        <Tab kit={props.kit} id="harness" label="Harness" isCurrent={tab === 'harness'} onPress={actions.showHarness} />
        <Tab kit={props.kit} id="prs" label="Pull requests" isCurrent={tab === 'prs'} onPress={actions.showPulls} />
      </Box>
      <Box flexDirection="row" flexShrink={0} gap="xs" alignItems="center">
        {props.children}
      </Box>
    </Box>
  )
}

// On a desktop every tab is one Box, so the current one's ground and the highlight the app draws on another under the
// pointer have the same shape and colour.
function Tab(props: { kit: Kit; id: string; label: string; isCurrent: boolean; onPress: OnPress }) {
  const { Box, Text, Button } = props.kit
  const { id, label, isCurrent, onPress } = props
  if (!props.kit.isDesktop) {
    return isCurrent ? <Text weight="semibold">{label}</Text> : <Button key={`tab-${id}`} label={label} plain dimColor onPress={onPress} />
  }

  const face = (
    <Box
      key={`tab-face:${id}`}
      height={BUTTON.height}
      paddingX="xs"
      paddingY={0}
      alignItems="center"
      {...ROUNDED}
      backgroundColor={isCurrent ? TINT.hover : undefined}
    >
      <Text weight={isCurrent ? 'semibold' : undefined} dimColor={!isCurrent} hover={isCurrent ? undefined : { dimColor: false }}>
        {label}
      </Text>
    </Box>
  )
  if (isCurrent) return face

  return (
    <Button key={`tab-${id}`} label={label} plain onPress={onPress}>
      {face}
    </Button>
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
        <LeadIcon kit={props.kit} paths={ICON.check} alt="Done" tone={TONE.green}>
          <Text size="footnote" color="success">
            ✓
          </Text>
        </LeadIcon>
      )}
      <Box flexGrow={1} flexShrink={1}>
        <Text size="footnote" color={isOk ? undefined : 'warning'} dimColor={isOk}>
          {props.notice.text}
        </Text>
      </Box>
      {props.notice.link === 'hooks' && props.onDetails && (
        <Button key="notice-details" label="Details" plain={plainOnTerminal(props.kit)} onPress={props.onDetails} />
      )}
      <IconButton kit={props.kit} id="dismiss" icon="x" name="Dismiss" plain={plainOnTerminal(props.kit)} onPress={props.onDismiss} />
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
// `isBack` marks the entry that returns to the menu before, the one command with an icon (‹ where none is drawn).
export type MenuEntry = { id: string; label: string; hotkey?: string; isBlocked?: boolean; isBack?: boolean; onPress: OnPress }

type MenuCardProps = { kit: Kit; groups: MenuEntry[][]; isRight?: boolean; top?: number }

// A dropdown's card: a rounded frame holding its groups of commands (FR-MENU-1). On a desktop it leaves the flow and
// covers what is under its button, as the branch list does and in the same frame (`DROPDOWN`): the engine paints a
// floating Box over what comes before it, so it must be the last child of the Box it is placed against, `top` lines from
// that Box's top. A rule parts its groups; it is cut at the card's edge, so the card takes a set width. Elsewhere the
// card stands in the flow and a blank row parts the groups.
export function MenuCard(props: MenuCardProps) {
  const { Box } = props.kit
  const { kit, groups, isRight, top = 0 } = props
  if (!kit.isDesktop) {
    return (
      <Box flexDirection="column" gap="md" borderStyle="round" borderDimColor paddingX={1} alignSelf={isRight ? 'flex-end' : undefined}>
        {groups.map(group => (
          <Box flexDirection="column">
            {group.map(entry => (
              <MenuButton kit={kit} entry={entry} />
            ))}
          </Box>
        ))}
      </Box>
    )
  }

  const needed = menuWidth(groups.flat().map(entry => entry.label))
  const width = isRight ? needed : Math.max(needed, MENU_CELLS)

  return (
    <Box
      key="floating-menu"
      position="absolute"
      top={top}
      left={isRight ? undefined : 0}
      right={isRight ? 0 : undefined}
      width={width}
      flexDirection="column"
      gap={GAP.tight}
      {...DROPDOWN}
    >
      {groups.flatMap((group, index) => [
        ...(index > 0 ? [<MenuRule kit={kit} width={width} />] : []),
        <Box flexDirection="column">
          {group.map(entry => (
            <MenuRow kit={kit} entry={entry} />
          ))}
        </Box>,
      ])}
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

// A command on a desktop: a row as the branch list draws one, lit whole (NFR-16).
function MenuRow(props: { kit: Kit; entry: MenuEntry }) {
  const { Box, Text } = props.kit
  const { kit, entry } = props

  return (
    <PressRow kit={kit} id={entry.id} row={`menu-line:${entry.id}`} name={entry.label} dimColor={entry.isBlocked} onPress={entry.onPress}>
      {entry.isBack && <LeadIcon kit={kit} paths={ICON.arrowLeft} alt={entry.label} />}
      <Box flexShrink={1}>
        <Text wrap="truncate-end" dimColor={entry.isBlocked}>
          {entry.label}
        </Text>
      </Box>
    </PressRow>
  )
}

// A command elsewhere: the app's plain button, as wide as its label.
function MenuButton(props: { kit: Kit; entry: MenuEntry }) {
  const { Box, Button } = props.kit
  const { entry } = props
  if (entry.isBack) {
    return (
      <Box flexDirection="row">
        <IconButton kit={props.kit} id={entry.id} icon="arrowLeft" text={entry.label} plain onPress={entry.onPress} />
      </Box>
    )
  }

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

// A Lucide icon (`ICON`) where the surface draws SVG; nothing elsewhere, where the caller draws a glyph or the text
// beside it says enough. `alt` is never empty: an empty one is a suspect for icons a desktop left out (OPEN-1).
export function Icon(props: { kit: Kit; paths: string; alt: string; tone?: string | Ink; size?: number; isDim?: boolean }) {
  const { Svg } = props.kit
  const size = props.size ?? 14
  if (!Svg) return null

  const source = svg(props.paths, props.tone ?? TONE.muted, size, props.isDim ? DIM_OPACITY : 1)

  return <Svg source={source} alt={props.alt} width={size} height={size} />
}

// An icon at the start of a line, centred on the first line of the text beside it; its children, the glyph, where
// the surface draws no SVG.
export function LeadIcon(props: { kit: Kit; paths: string; alt: string; tone?: string; children?: JSX.Children }) {
  const { Box, Svg } = props.kit
  if (!Svg) return <Box flexShrink={0}>{props.children}</Box>

  return (
    <Box height={1} flexShrink={0} flexDirection="row" alignItems="center">
      <Icon kit={props.kit} paths={props.paths} alt={props.alt} tone={props.tone} />
    </Box>
  )
}

// `text` is the word beside the icon; `name` what a screen reader says, the word itself when absent; `glyph` replaces
// the icon's own on the terminal, where one icon stands for two.
type IconButtonProps = {
  kit: Kit
  id: string
  icon?: ButtonIcon
  text?: string
  name?: string
  glyph?: string
  plain?: true
  dimColor?: boolean
  // The main button of its area; `counts` are more icons on it, each with its number (Sync's ↓3 ↑2).
  isPrimary?: boolean
  counts?: readonly { icon: ButtonIcon; text: string }[]
  hotkey?: string
  onPress: OnPress
}

// Every Button with an icon, alone or beside its word, or the word alone where only one of two states has an icon. A
// desktop draws the icon; VS Code draws a Button's label alone and the terminal no SVG, so there the glyph leads the
// label.
export function IconButton(props: IconButtonProps) {
  const { Button, Svg } = props.kit
  const { id, icon, text, plain, dimColor, isPrimary, counts = [], hotkey, onPress } = props
  if (props.kit.isDesktop && Svg) {
    if (isPrimary) return <PrimaryButton {...props} />

    return icon && !text ? <LiveIcon {...props} /> : <WordButton {...props} />
  }

  const glyph = props.glyph ?? (icon && (BUTTON_ICON[icon].glyph ?? props.name))
  const label = [glyph, text, ...counts.map(count => `${BUTTON_ICON[count.icon].glyph ?? ''}${count.text}`)].filter(Boolean).join(' ')
  const variant = isPrimary ? 'primary' : undefined

  return <Button key={id} label={label} plain={plain} variant={variant} dimColor={dimColor} hotkey={hotkey} onPress={onPress} />
}

// The most of a picker's words that show off the desktop, where nothing cuts a Button's label to its room.
const PICKER_CHARS = 40

// A Button that opens a list the pane draws itself, where a Select can't do what the list has to: on a desktop it looks
// like the app's own Select, its words cut to fit, then the caret; elsewhere the words, cut in the middle, and ▾. A card
// for the reason `WordButton` gives. Mobile has no field to search in, so there the words stand alone.
export function PickerButton(props: { kit: Kit; id: string; name: string; text: string; onPress: OnPress }) {
  const { Box, Text, Button, Svg } = props.kit
  const { kit, id, name, text, onPress } = props
  if (!kit.Input) return <Text weight="semibold">{text}</Text>
  if (!kit.isDesktop || !Svg) {
    return <Button key={id} label={`${middleCut(text, PICKER_CHARS)} ${BUTTON_ICON.chevronDown.glyph}`} onPress={onPress} />
  }

  return (
    <Button key={id} label={name} plain onPress={onPress}>
      <Box
        key={`icon:${id}`}
        height={BUTTON.height}
        flexDirection="row"
        gap="xs"
        alignItems="center"
        paddingX="md"
        paddingY={0}
        borderStyle="single"
        borderColor={BUTTON.border}
        backgroundColor={FIELD_GROUND}
      >
        <Box flexShrink={1}>
          <Text wrap="truncate-end">{text}</Text>
        </Box>
        <Icon kit={kit} paths={ICON.chevronDown} alt={name} />
      </Box>
    </Button>
  )
}

// ↻ at the right of every tab's top bar.
export function RefreshButton(props: { kit: Kit; id: string; onPress: OnPress }) {
  const { kit, id, onPress } = props

  return (
    <IconButton kit={kit} id={id} icon="rotateCw" name="Refresh" plain={plainOnTerminal(kit)} hotkey={shortcut(kit, 'r')} onPress={onPress} />
  )
}

// ‹ Back, from a file's diff and from View file to the lists.
export function BackButton(props: { kit: Kit; id: string; onPress: OnPress }) {
  const { kit, id, onPress } = props

  return <IconButton kit={kit} id={id} icon="arrowLeft" text="Back" plain={plainOnTerminal(kit)} hotkey={shortcut(kit, 'b')} onPress={onPress} />
}

// An icon with no word, on a desktop: the icon alone, with no ground, moving while the pointer is on it. A Button's
// card can neither swap nor move what it holds, so the icon is drawn under the Button: at rest a still one, which the
// pointer pushes out of the clipped Box, and in its place the moving one. The Button lies over both with an empty
// drawing, so it alone takes the press and the focus. One that can't act (`dimColor`) is faded and stays still.
function LiveIcon(props: IconButtonProps) {
  const { Box, Svg } = props.kit
  const { kit, id, icon, dimColor } = props
  if (!Svg || !icon) return null

  const { size, width, height } = props.plain ? ICON_BUTTON.inRow : ICON_BUTTON.alone
  const name = props.name ?? icon
  const drawn = liveSize(size)

  return (
    <Box key={`icon:${id}`} width={width} height={height} flexShrink={0} overflow="hidden">
      <Layer kit={kit} hover={dimColor ? undefined : { top: 3, bottom: -3 }}>
        <Svg source={liveSvg(ICON[icon], size, { opacity: dimColor ? DIM_OPACITY : undefined })} alt={name} width={drawn} height={drawn} />
      </Layer>
      {!dimColor && (
        <Layer kit={kit} display="none" hover={{ display: 'flex' }}>
          <Svg source={liveSvg(ICON[icon], size, { move: BUTTON_ICON[icon].move })} alt={name} width={drawn} height={drawn} />
        </Layer>
      )}
      <Layer kit={kit}>
        <ClearButton {...props} name={name} width={width} height={height} />
      </Layer>
    </Box>
  )
}

// A Button to lay over what is drawn under it, on a desktop: a card that holds an empty drawing.
function ClearButton(
  props: { kit: Kit; id: string; name: string; width?: number; height: number } & Pick<IconButtonProps, 'dimColor' | 'hotkey' | 'onPress'>,
) {
  const { Box, Button, Svg } = props.kit
  const { id, name, width, height, dimColor, hotkey, onPress } = props
  if (!Svg) return null

  return (
    <Button key={id} label={name} plain dimColor={dimColor} hotkey={hotkey} onPress={onPress}>
      <Box width={width} height={height}>
        <Svg source={svg('', 'none', 1)} alt={name} width={1} height={1} />
      </Box>
    </Button>
  )
}

// The Button of a desktop row, laid over the whole Box that holds it, `lines` tall. The app lights a Button under the
// pointer and a mod can't stop it, so the row's words are drawn under this one, and its light is the row's only one.
export function RowButton(props: { kit: Kit; id: string; name: string; lines?: number; dimColor?: boolean; onPress: OnPress }) {
  const { Box } = props.kit

  return (
    <Box position="absolute" top={0} bottom={0} left={0} right={0} flexDirection="column" alignItems="stretch" justifyContent="center">
      <ClearButton
        kit={props.kit}
        id={props.id}
        name={props.name}
        height={props.lines ?? 1}
        dimColor={props.dimColor}
        onPress={props.onPress}
      />
    </Box>
  )
}

// A list's row that opens something, lit as one on a desktop by the `RowButton` over it.
// `actions` (a `HoverActions`) lie over the Button in turn. With the pointer on one the Button is not under it, so a
// ground like the app's lights instead: both take the same `group`, which no other row may have (64 characters at
// most). Elsewhere the Button holds the content, with the actions and `aside` beside it. `below` is a second line, one
// line tall, across the whole row; a row with one has no actions. A row of one line is as high as a button on a desktop
// (`ROW_HEIGHT`), and the Button over it with it, unless `height` says otherwise, in lines. `dimColor` marks one that
// can't act; its words are the caller's to dim.
export function PressRow(props: {
  kit: Kit
  id: string
  row: string
  name: string
  indent?: number
  height?: number
  group?: string
  actions?: JSX.Children
  aside?: JSX.Children
  below?: JSX.Element | null
  dimColor?: boolean
  onPress: OnPress
  children?: JSX.Children
}) {
  const { Box, Button } = props.kit
  const { kit, id, row, name, indent, group, actions, aside, below, onPress, children } = props
  if (!kit.isDesktop) {
    const line = (
      <Box key={row} flexDirection="row" gap="sm" alignItems="center" paddingLeft={indent}>
        <Box flexGrow={1} flexShrink={1}>
          <Button key={id} plain onPress={onPress}>
            <Box flexDirection="row" gap="sm" alignItems="center">
              {children}
            </Box>
          </Button>
        </Box>
        {actions}
        {aside}
      </Box>
    )

    return below ? (
      <Box flexDirection="column">
        {line}
        {below}
      </Box>
    ) : (
      line
    )
  }

  const words = (
    <Box flexDirection="row" flexGrow={1} flexShrink={1} gap="sm" alignItems="center">
      {children}
    </Box>
  )
  const height = props.height ?? ROW_HEIGHT
  const button = <RowButton kit={kit} id={id} name={name} lines={below ? 2 : height} dimColor={props.dimColor} onPress={onPress} />
  if (below) {
    return (
      <Box key={row} flexDirection="column" paddingLeft={indent ?? 1} paddingRight={1}>
        <Box flexDirection="row" gap="sm" alignItems="center">
          {words}
          {aside}
        </Box>
        <Box height={1} alignItems="center">
          {below}
        </Box>
        {button}
      </Box>
    )
  }

  return (
    <Box key={row} flexDirection="row" gap="sm" alignItems="center" height={height} paddingLeft={indent ?? 1} paddingRight={1}>
      {words}
      {group && (
        <Box
          position="absolute"
          top={0}
          bottom={0}
          left={0}
          right={0}
          padding={0}
          {...ROUNDED}
          hover={{ scope: group, backgroundColor: TINT.hover }}
        />
      )}
      {button}
      {actions}
      {aside}
    </Box>
  )
}

// A Box laid over the whole of the one that holds it, its content in the middle.
function Layer(props: { kit: Kit; display?: 'none'; hover?: BoxHoverProps; children?: JSX.Children }) {
  const { Box } = props.kit

  return (
    <Box
      position="absolute"
      top={0}
      bottom={0}
      left={0}
      right={0}
      alignItems="center"
      justifyContent="center"
      display={props.display}
      hover={props.hover}
    >
      {props.children}
    </Box>
  )
}

// An icon beside its word, on a desktop. The desktop pads its own grey button by 12 px on every side of a card, so one
// with an icon would stand 38 px high beside a 28 px one: the card is always `plain`, which has no chrome, and its Box
// draws the native button's (`BUTTON`), or, for a bare one, a line's height and room at the sides. The app lights both
// under the pointer. `dimColor` does not reach into a card, so the word and the icon are dimmed here.
function WordButton(props: IconButtonProps) {
  const { Box, Text, Button } = props.kit
  const { id, icon, text, plain, dimColor } = props
  const name = props.name ?? text ?? ''
  const chrome = plain
    ? ({ height: 1, paddingX: 'xs' } as const)
    : ({
        height: BUTTON.height,
        paddingX: 'md',
        paddingY: 0,
        borderStyle: 'single',
        borderColor: BUTTON.border,
        backgroundColor: BUTTON.ground,
      } as const)

  return (
    <Button key={id} label={name} plain dimColor={dimColor} hotkey={props.hotkey} onPress={props.onPress}>
      <Box key={`icon:${id}`} flexDirection="row" gap="xs" alignItems="center" {...chrome}>
        {icon && <Icon kit={props.kit} paths={ICON[icon]} alt={name} isDim={dimColor && !plain} />}
        <Text wrap="truncate-end" dimColor={dimColor} hover={dimColor ? { dimColor: false } : undefined}>
          {text}
        </Text>
      </Box>
    </Button>
  )
}

// The main button with icons, on a desktop: a `plain` card for the reason `WordButton` gives, drawing the native primary
// button (`PRIMARY`). The app's own light under the pointer can't be seen on this fill, so the Box inside lays the
// native hover over it, and the border does the same for the pixel around it.
function PrimaryButton(props: IconButtonProps) {
  const { Box, Text, Button } = props.kit
  const { id, icon, text, counts = [] } = props
  const name = props.name ?? text ?? ''
  const icons = (shown: ButtonIcon) => <Icon kit={props.kit} paths={ICON[shown]} alt={name} tone={PRIMARY.ink} />
  const words = (shown?: string) => (
    <Text color={PRIMARY.text} weight="medium">
      {shown}
    </Text>
  )

  return (
    <Button key={id} label={name} plain variant="primary" hotkey={props.hotkey} onPress={props.onPress}>
      <Box
        key={`icon:${id}`}
        height={BUTTON.height}
        padding={0}
        overflow="hidden"
        alignItems="stretch"
        borderStyle="single"
        borderColor={BUTTON.border}
        backgroundColor={PRIMARY.ground}
        hover={{ borderColor: PRIMARY.shade }}
      >
        <Box flexDirection="row" gap="xs" alignItems="center" paddingX="md" hover={{ backgroundColor: PRIMARY.shade }}>
          {icon && icons(icon)}
          {words(text)}
          {counts.map(count => (
            <Box flexDirection="row" alignItems="center">
              {icons(count.icon)}
              {words(count.text)}
            </Box>
          ))}
        </Box>
      </Box>
    </Button>
  )
}

// Row actions: shown on hover where the pointer is reported (desktop), always on the terminal (NFR-4).
export function HoverActions(props: { kit: Kit; group?: string; children?: JSX.Children }) {
  const { Box } = props.kit
  const { group, children } = props
  const { isDesktop } = props.kit

  return (
    <Box
      flexDirection="row"
      gap="xs"
      flexShrink={0}
      display={isDesktop ? 'none' : 'flex'}
      hover={isDesktop ? { display: 'flex' } : undefined}
    >
      {isDesktop && group ? (
        <Box flexDirection="row" gap="xs" hover={{ scope: group, backgroundColor: ROUNDED.borderColor }}>
          {children}
        </Box>
      ) : (
        children
      )}
    </Box>
  )
}

// A heading above a part of a tab: small, semibold and dimmed, in capitals as the caller writes it. `isLit` brightens
// it while the pointer is on the keyed Box that holds it.
export function Caption(props: { kit: Kit; isLit?: boolean; children?: JSX.Children }) {
  const { Text } = props.kit

  return (
    <Text size="caption" weight="semibold" dimColor hover={props.isLit ? { dimColor: false } : undefined}>
      {props.children}
    </Text>
  )
}

// A count in a small pill: on a desktop a translucent ground with round ends, which a Text's own ground can't have, so
// a Box draws it, its border there for the corners alone; dim text on the terminal.
export function CountPill(props: { kit: Kit; count: number }) {
  const { Box, Text } = props.kit
  if (!props.kit.isDesktop) return <Text dimColor>{String(props.count)}</Text>

  return (
    <Box flexShrink={0} paddingX="xs" paddingY={0} {...ROUNDED} backgroundColor={TINT.neutral}>
      <Text size="caption" weight="semibold" dimColor tabular>
        {String(props.count)}
      </Text>
    </Box>
  )
}

// The width of a list's age column on a desktop, in digit widths: room for "12mo" in small mono.
const AGE_WIDTH = 3.5

// A row's age (`2h`, `3w`), in a column of its own on a desktop, so the ages of a list end in one line.
export function AgeColumn(props: { kit: Kit; age: string }) {
  const { Box, Text } = props.kit
  const age = (
    <Text size="caption" mono dimColor tabular>
      {props.age || ' '}
    </Text>
  )
  if (!props.kit.isDesktop) return age

  return (
    <Box width={AGE_WIDTH} flexShrink={0} justifyContent="flex-end">
      {age}
    </Box>
  )
}

// A message in place of a list: its title, then what the caller has to say about it.
export function Centred(props: { kit: Kit; title: string; children?: JSX.Children }) {
  const { Box, Text } = props.kit

  return (
    <Box flexDirection="column" alignItems="center" gap="xs" paddingY={1}>
      <Text weight="semibold">{props.title}</Text>
      {props.children}
    </Box>
  )
}
