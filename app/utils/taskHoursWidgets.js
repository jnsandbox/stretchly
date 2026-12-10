// What the Tasks and time view and the Long break window draw of the task-hours day result.

// The value the task-hours module stores for time that is not work.
const notWork = 'not-work'
const noChoice = ''

// Workspaces, Brave sites, Terminal and Other whose chats, parts, windows or entries are unfolded, kept across redraws.
const unfoldedEntries = new Set()
// Set while a task typed into the Add task field is saved, so the redrawn field takes the
// cursor back for the next task.
let addingTask = false
// A typed time of day that typing more cannot change, so it is stored as it is typed; shorter
// forms such as `8` or `830` wait for Enter or leaving the field. The module checks hours and minutes.
const completeTime = /^\s*(\d{1,2}[:.]\d{2}|\d{4})\s*$/
// How long the confirmation of a write stays up.
const savedShownMilliseconds = 2000

// `redraw` says whether it could load a day result, so a window can fall back without one.
// A window with a `savedElement` shows there that each change was written, or that it was not.
export function taskHoursActions ({ errorElement, savedElement = null, draw, shownDate = () => null }) {
  const showError = (error) => {
    errorElement.textContent = `Could not save or load task hours: ${error.message}`
    errorElement.classList.remove('hidden')
  }
  let hideSavedTimeout = null
  const showSaved = (saved) => {
    if (savedElement === null) return
    clearTimeout(hideSavedTimeout)
    savedElement.textContent = saved ? 'Saved' : 'Not saved'
    savedElement.classList.toggle('failed', !saved)
    savedElement.classList.add('shown')
    // A failed write stays on show until a later one succeeds.
    if (saved) hideSavedTimeout = setTimeout(() => savedElement.classList.remove('shown'), savedShownMilliseconds)
  }
  const actions = {
    change: async (action) => {
      try {
        await action()
        errorElement.classList.add('hidden')
        showSaved(true)
      } catch (error) {
        showError(error)
        showSaved(false)
      }
      await actions.redraw()
    },
    confirmSaved: () => showSaved(true),
    redraw: async () => {
      let result
      try {
        result = await window.taskHours.dayResult(shownDate())
      } catch (error) {
        showError(error)
        return false
      }
      draw(result)
      return true
    }
  }
  return actions
}

export function cell (text, ...classNames) {
  const element = document.createElement('span')
  element.textContent = text
  element.classList.add(...classNames)
  return element
}

// The field holds only what was typed. Today an empty Start is estimated as the log's first
// input, which the hint says; on an earlier day the first input is only a hint.
export function drawStart (container, result, actions) {
  const hint = result.estimated.start !== null
    ? `first input ${result.estimated.start}, estimated until Start is typed`
    : result.firstInput === null ? null : `first input ${result.firstInput}`
  const store = (typed) => window.taskHours.setStart({ date: result.date, start: typed })
  const estimatedStart = result.estimated.start
  let useEstimateButton = null
  if (estimatedStart !== null) {
    useEstimateButton = document.createElement('button')
    useEstimateButton.textContent = `Use ${estimatedStart}`
    useEstimateButton.onclick = () => actions.change(() => store(estimatedStart))
  }
  drawTimeOfDay(container, actions, { label: 'Start', value: result.start, hint, store, button: useEstimateButton })
}

export function drawEnd (container, result, actions) {
  drawTimeOfDay(container, actions, {
    label: 'End',
    value: result.end,
    hint: result.estimated.end === null ? null : `now, ${result.estimated.end}, estimated until End is typed`,
    store: (typed) => window.taskHours.setEnd({ date: result.date, end: typed })
  })
}

function drawTimeOfDay (container, actions, { label, value, hint, store, button = null }) {
  container.replaceChildren()
  const field = document.createElement('input')
  field.type = 'text'
  field.placeholder = 'hh:mm'
  field.value = value ?? ''
  // Redrawing removes the field, which blurs it, so the field is done after its first save or Escape.
  let finished = false
  const save = () => {
    if (finished || field.value.trim() === (value ?? '')) return
    finished = true
    actions.change(() => store(field.value))
  }
  // A window closed with the cursor still in the field never blurs it, so a complete time is
  // stored as it is typed. Redrawing and any error wait for Enter or leaving the field, so typing is not interrupted.
  field.oninput = () => {
    if (completeTime.test(field.value)) store(field.value).then(actions.confirmSaved, () => {})
  }
  field.onkeydown = (event) => {
    if (event.key === 'Enter') save()
    if (event.key === 'Escape') {
      finished = true
      actions.redraw()
    }
  }
  field.onblur = save
  container.append(cell(label, 'label'), field)
  if (button !== null) {
    // The press keeps focus in the field and finishes it, so half a typed time is not saved over the button's.
    button.onmousedown = (event) => event.preventDefault()
    button.addEventListener('click', () => { finished = true }, { capture: true })
    container.append(button)
  }
  if (hint !== null) container.append(cell(hint, 'hint'))
}

function bookedText (hours) {
  return `${hours.toFixed(2)} h`
}

// A hand-set value shows with its unit, as `1.25 h`; an empty field shows the proportional
// share greyed, and emptying a field clears its hand-set value.
function bookedHoursField (task, date, actions) {
  const field = document.createElement('input')
  field.type = 'text'
  field.classList.add('booked')
  const storedText = task.handSetHours === null ? '' : bookedText(task.handSetHours)
  field.value = storedText
  field.placeholder = bookedText(task.bookedHours)
  field.title = 'Type hours or minutes, like 1h30, 45m or 1.5, to fix this task\'s booked hours; empty it to go back to its share.'
  let finished = false
  const save = () => {
    if (finished || field.value.trim() === storedText) return
    finished = true
    actions.change(() => window.taskHours.setBookedHours({ date, task: task.id, hours: field.value }))
  }
  field.onkeydown = (event) => {
    if (event.key === 'Enter') save()
    if (event.key === 'Escape') {
      finished = true
      actions.redraw()
    }
  }
  field.onblur = save
  return field
}

// A field saved on Enter or on leaving it when its text changed; Escape puts the stored text back.
function savedTextField (storedText, actions, store) {
  const field = document.createElement('input')
  field.type = 'text'
  field.value = storedText
  // Redrawing removes the field, which blurs it, so the field is done after its first save or Escape.
  let finished = false
  const save = () => {
    if (finished || field.value.trim() === storedText) return
    finished = true
    actions.change(() => store(field.value))
  }
  field.onkeydown = (event) => {
    if (event.key === 'Enter') save()
    if (event.key === 'Escape') {
      finished = true
      actions.redraw()
    }
  }
  field.onblur = save
  return field
}

// The fourth column holds the Remove buttons.
export function drawTaskTotals (totals, { date, tasks, earlierDescriptions, notWorkDuration, notWorkSeconds, noTaskDuration, noTaskSeconds }, actions) {
  totals.replaceChildren()
  const row = (...cells) => totals.append(...cells, cell(''))
  if (tasks.length === 0) {
    totals.append(cell('No tasks on this day yet.', 'empty'))
  } else {
    appendHeading(row)
  }
  for (const task of tasks) {
    const name = savedTextField(task.description, actions, (typed) => window.taskHours.renameTask({ date, task: task.id, description: typed }))
    name.title = 'Type to rename the task on this day.'
    const removeButton = document.createElement('button')
    removeButton.textContent = 'Remove'
    removeButton.onclick = () => actions.change(() => window.taskHours.removeTask({ date, task: task.id }))
    totals.append(name, cell(task.duration, 'duration'), bookedHoursField(task, date, actions), removeButton)
  }
  appendUnbookedRows(row, { notWorkDuration, notWorkSeconds, noTaskDuration, noTaskSeconds })
  totals.append(...addTaskField(date, earlierDescriptions, actions))
}

// `row` appends one row of the table's cells.
function appendHeading (row, bookedLabel = 'Booked') {
  row(cell('', 'heading'), cell('Focus', 'heading', 'duration'), cell(bookedLabel, 'heading', 'duration'))
}

// The break window has no day total to explain an estimate, so its heading says it.
function bookedLabel ({ dayTotal, estimated }) {
  if (!dayTotal.estimated) return 'Booked'
  return estimated.end !== null ? 'Booked so far' : 'Booked, Start estimated'
}

function appendUnbookedRows (row, { notWorkDuration, notWorkSeconds, noTaskDuration, noTaskSeconds }) {
  if (notWorkSeconds > 0) row(cell('Not work', 'name'), cell(notWorkDuration, 'duration'), cell('', 'duration'))
  // Unassigned time is spread over the tasks, so it has no booked value of its own.
  if (noTaskSeconds > 0) row(cell('No task', 'name'), cell(noTaskDuration, 'duration'), cell('', 'duration'))
}

// The day line as centred lines, one per part, the break counts in smaller type. Without a
// Start known only the counts are drawn.
export function drawBreakDayLines (container, { since, soFar, breakCounts }) {
  const line = (text, ...classNames) => {
    const element = document.createElement('p')
    element.textContent = text
    element.classList.add('break-day-line', ...classNames)
    return element
  }
  container.replaceChildren(
    ...[since, soFar].filter(text => text !== null).map(text => line(text)),
    line(breakCounts, 'break-counts')
  )
}

// The break window's table takes no input, and books today so far: until End is typed,
// as if the day ended now.
export function drawBreakTaskTable (table, { tasks, notWorkDuration, notWorkSeconds, noTaskDuration, noTaskSeconds, focusDuration, dayTotal, estimated }) {
  table.replaceChildren()
  if (tasks.length === 0) {
    table.append(cell('No tasks today.', 'empty'))
    return
  }
  const row = (...cells) => table.append(...cells)
  appendHeading(row, bookedLabel({ dayTotal, estimated }))
  for (const task of tasks) {
    const booked = task.handSetHours === null ? bookedText(task.bookedHours) : `${bookedText(task.bookedHours)}, set`
    row(cell(task.description, 'name'), cell(task.duration, 'duration'), cell(booked, 'duration'))
  }
  appendUnbookedRows(row, { notWorkDuration, notWorkSeconds, noTaskDuration, noTaskSeconds })
  // A day that books nothing, with no Start known, has no booked total to show.
  row(
    cell('Total', 'name', 'sum'),
    cell(focusDuration, 'duration', 'sum'),
    cell(dayTotal.incomplete ? '' : bookedText(dayTotal.bookedHours), 'duration', 'sum')
  )
}

// The field with the browser's own suggestion list of earlier days' descriptions: picking one
// only fills the field, and Enter adds it.
function addTaskField (date, earlierDescriptions, actions) {
  const suggestions = document.createElement('datalist')
  suggestions.id = 'earlier-descriptions'
  suggestions.append(...earlierDescriptions.map(description => Object.assign(document.createElement('option'), { value: description })))
  const field = document.createElement('input')
  field.type = 'text'
  field.placeholder = 'Add task, then Enter'
  field.setAttribute('list', suggestions.id)
  field.onkeydown = async (event) => {
    if (event.key === 'Escape') field.value = ''
    if (event.key !== 'Enter' || field.value.trim() === '') return
    addingTask = true
    try {
      await actions.change(() => window.taskHours.addTask({ date, description: field.value }))
    } finally {
      addingTask = false
    }
  }
  if (addingTask) setTimeout(() => field.focus(), 0)
  return [field, suggestions]
}

// The booked day total, with the parts it is made of.
export function drawDayTotal (container, { dayTotal, breaks, tasks, estimated, isToday }) {
  container.replaceChildren()
  if (dayTotal.incomplete) {
    const missing = isToday ? 'until Start is typed or the log has a first input today, with End after Start' : 'until Start and End are typed, with End after Start'
    container.append(cell(`Books nothing ${missing}.`, 'empty', 'note'))
    return
  }
  container.append(
    cell('Start to End', 'name'), cell(dayTotal.spanDuration, 'duration'),
    breaks === null ? cell('Left out', 'name') : cell('Breaks', 'name'),
    cell(`− ${breaks === null ? dayTotal.leftOutDuration : dayTotal.breakDuration}`, 'duration'),
    cell('Not work in working time', 'name'), cell(`− ${dayTotal.notWorkDuration}`, 'duration'),
    cell('Working time', 'name', 'sum'), cell(dayTotal.workDuration, 'duration', 'sum')
  )
  container.append(cell('Booked, to the nearest quarter hour', 'name', 'sum'), cell(bookedText(dayTotal.bookedHours), 'duration', 'sum'))
  if (dayTotal.estimated) {
    const estimates = [
      estimated.start === null ? null : `Start as the first input, ${estimated.start}`,
      estimated.end === null ? null : `End as now, ${estimated.end}`
    ].filter(estimate => estimate !== null)
    container.append(cell(`An estimate, with ${estimates.join(' and ')}. The export books the day once Start and End are typed.`, 'empty', 'note'))
  }
  if (dayTotal.handSetAndCallsExceed) {
    container.append(cell('Typed hours and calls add up to more than the day total, so the other tasks get nothing.', 'empty', 'warning'))
  }
  if (dayTotal.noTaskHours > 0) {
    const anyHandSet = tasks.some(task => task.handSetHours !== null)
    const unbookedTasks = anyHandSet ? 'no task without typed hours' : 'no task picked for an entry'
    container.append(cell(`${bookedText(dayTotal.noTaskHours)} of the day is not booked to any task, because ${unbookedTasks} had focus outside calls. Pick a task for an entry, or type the hours into Booked.`, 'empty', 'warning'))
  }
}

export function drawUsage (usage, result, actions) {
  usage.replaceChildren()
  if (result.usageWarning !== null) {
    usage.append(cell(result.usageWarning, 'empty'))
    return
  }
  for (const entry of result.entries) {
    const children = entry.chats || entry.parts || entry.children || []
    const foldable = children.length > 0
    const unfolded = !foldable || unfoldedEntries.has(entry.name)
    const nameCell = cell(foldable ? `${unfolded ? '▾' : '▸'} ${entry.name}` : entry.name, 'name')
    if (foldable) {
      nameCell.classList.add('foldable')
      nameCell.onclick = () => {
        if (unfoldedEntries.has(entry.name)) unfoldedEntries.delete(entry.name)
        else unfoldedEntries.add(entry.name)
        drawUsage(usage, result, actions)
      }
    }
    const picker = taskPicker(result.tasks, entry.task, 'No task', { date: result.date, entry: entry.name }, actions)
    usage.append(nameCell, cell(entry.duration, 'duration'), picker)
    if (!unfolded) continue
    for (const child of children) {
      // An entry under Other is assigned by its own name, like a listed entry.
      const choice = entry.chats
        ? { date: result.date, entry: entry.name, chat: child.key }
        : entry.parts ? { date: result.date, entry: entry.name, part: child.key } : { date: result.date, entry: child.key }
      usage.append(
        cell(child.name, 'name', 'child'),
        cell(child.duration, 'duration', 'child'),
        taskPicker(result.tasks, child.task, `As ${entry.childrenFollow}`, choice, actions)
      )
    }
  }
}

export function taskPicker (tasks, currentTask, noChoiceLabel, where, actions) {
  const picker = document.createElement('select')
  const addOption = (value, label) => {
    const option = document.createElement('option')
    option.value = value
    option.textContent = label
    picker.append(option)
  }
  addOption(noChoice, noChoiceLabel)
  for (const task of tasks) addOption(String(task.id), task.description)
  addOption(notWork, 'Not work')
  picker.value = currentTask === null ? noChoice : String(currentTask)
  picker.onchange = () => {
    const task = picker.value === noChoice ? null : picker.value === notWork ? notWork : Number(picker.value)
    actions.change(() => window.taskHours.assign({ ...where, task }))
  }
  return picker
}
