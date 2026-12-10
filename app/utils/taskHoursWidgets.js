// What the Tasks and time view and the Long break window both draw of the task-hours day result.

// The value the task-hours module stores for time that is not work.
const notWork = 'not-work'
const noChoice = ''
const newTaskChoice = 'new-task'

// Workspaces, Brave sites and Other whose chats, parts or entries are unfolded, kept across redraws.
const unfoldedEntries = new Set()
// Per kind of row inside an entry, as the day result names it: where the rows are, how one is
// assigned, and what an unassigned one follows. An entry under Other is assigned by its own name.
const childKinds = {
  chat: { rows: entry => entry.chats, choice: (entry, child) => ({ entry: entry.name, chat: child.name }), followsLabel: 'As workspace' },
  part: { rows: entry => entry.parts, choice: (entry, child) => ({ entry: entry.name, part: child.name }), followsLabel: 'As site' },
  entry: { rows: entry => entry.children, choice: (entry, child) => ({ entry: child.name }), followsLabel: 'As Other' }
}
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
// input, which the hint says; on an earlier day the first input is only a hint. Without
// `typing` the window takes no keyboard focus, so Start shows as text.
export function drawStart (container, result, actions, { typing = true } = {}) {
  const hint = result.estimated.start !== null
    ? `first input ${result.estimated.start}, estimated until Start is typed`
    : result.firstInput === null ? null : `first input ${result.firstInput}`
  if (!typing) {
    container.replaceChildren(cell('Start', 'label'), result.start === null ? cell('typed in Tasks and time', 'hint') : cell(result.start, 'value'))
    if (hint !== null) container.append(cell(hint, 'hint'))
    return
  }
  drawTimeOfDay(container, actions, {
    label: 'Start',
    value: result.start,
    hint,
    store: (typed) => window.taskHours.setStart({ date: result.date, start: typed })
  })
}

export function drawEnd (container, result, actions) {
  drawTimeOfDay(container, actions, {
    label: 'End',
    value: result.end,
    hint: result.estimated.end === null ? null : `now, ${result.estimated.end}, estimated until End is typed`,
    store: (typed) => window.taskHours.setEnd({ date: result.date, end: typed })
  })
}

function drawTimeOfDay (container, actions, { label, value, hint, store }) {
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
  // A break window is destroyed without unloading its page, so a complete time is stored as
  // it is typed. Redrawing and any error wait for Enter or leaving the field, so typing is not interrupted.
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
  if (hint !== null) container.append(cell(hint, 'hint'))
}

function bookedText (hours) {
  return `${hours.toFixed(2)} h`
}

// A hand-set value shows as typed; an empty field shows the proportional share greyed, and
// emptying a field clears its hand-set value.
function bookedHoursField (task, date, actions) {
  const field = document.createElement('input')
  field.type = 'text'
  field.classList.add('booked')
  const storedText = task.handSetHours === null ? '' : String(task.handSetHours)
  field.value = storedText
  field.placeholder = task.bookedHours.toFixed(2)
  field.title = 'Type hours to fix this task\'s booked hours; empty it to go back to its share.'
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

// A `yyyy-mm-dd` day key in words, such as `Tuesday, 3 November 2026`.
function longDate (date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function drawTaskTotals (totals, { date, tasks, notWorkDuration, notWorkSeconds, noTaskDuration, noTaskSeconds }, actions, { editable }) {
  totals.replaceChildren()
  // Unassigned time is spread over the tasks, so it has no booked value of its own.
  const noTaskRow = noTaskSeconds > 0 ? [cell('No task', 'name'), cell(noTaskDuration, 'duration'), cell('', 'duration'), cell('', 'done')] : []
  if (tasks.length === 0) {
    totals.append(cell(editable ? 'No tasks yet. Type one into a task picker below.' : 'No tasks yet. New tasks are typed in Tasks and time.', 'empty'), ...noTaskRow)
    return
  }
  totals.append(cell('', 'heading'), cell('Focus', 'heading', 'duration'), cell('Booked', 'heading', 'duration'), cell('', 'heading'))
  for (const task of tasks) {
    const booked = editable
      ? bookedHoursField(task, date, actions)
      : cell(task.handSetHours === null ? bookedText(task.bookedHours) : `${bookedText(task.bookedHours)}, set`, 'duration')
    const name = cell(task.description, 'name')
    name.title = `First day: ${longDate(task.firstDate)}`
    totals.append(name, cell(task.duration, 'duration'), booked)
    if (task.done) {
      totals.append(cell('done', 'done'))
    } else if (editable) {
      const doneButton = document.createElement('button')
      doneButton.textContent = 'Mark done'
      doneButton.onclick = () => actions.change(() => window.taskHours.markTaskDone(task.id))
      totals.append(doneButton)
    } else {
      totals.append(cell('', 'done'))
    }
  }
  if (notWorkSeconds > 0) totals.append(cell('Not work', 'name'), cell(notWorkDuration, 'duration'), cell('', 'duration'), cell('', 'done'))
  totals.append(...noTaskRow)
}

// The booked day total, with the parts it is made of where `withParts` is set.
export function drawDayTotal (container, { dayTotal, breaks, tasks, estimated, isToday }, { withParts }) {
  container.replaceChildren()
  if (dayTotal.incomplete) {
    const missing = isToday ? 'until Start is typed or the log has a first input today, with End after Start' : 'until Start and End are typed, with End after Start'
    container.append(cell(`Books nothing ${missing}. Start and End are typed in Tasks and time.`, 'empty', 'incomplete'))
    return
  }
  if (withParts) {
    container.append(
      cell('Start to End', 'name'), cell(dayTotal.spanDuration, 'duration'),
      breaks === null ? cell('Left out', 'name') : cell('Breaks', 'name'),
      cell(`− ${breaks === null ? dayTotal.leftOutDuration : dayTotal.breakDuration}`, 'duration'),
      cell('Not work in working time', 'name'), cell(`− ${dayTotal.notWorkDuration}`, 'duration'),
      cell('Working time', 'name', 'sum'), cell(dayTotal.workDuration, 'duration', 'sum')
    )
  }
  container.append(cell('Booked, to the nearest quarter hour', 'name', 'sum'), cell(bookedText(dayTotal.bookedHours), 'duration', 'sum'))
  if (dayTotal.estimated) {
    const estimates = [
      estimated.start === null ? null : `Start as the first input, ${estimated.start}`,
      estimated.end === null ? null : `End as now, ${estimated.end}`
    ].filter(estimate => estimate !== null)
    container.append(cell(`An estimate, with ${estimates.join(' and ')}. The export books the day once Start and End are typed.`, 'empty', 'incomplete'))
  }
  if (dayTotal.handSetExceeds) {
    container.append(cell('Hand-set booked hours add up to more than the day total, so the other tasks get nothing.', 'empty', 'incomplete'))
  }
  if (dayTotal.bookedToNoTask) {
    const anyHandSet = tasks.some(task => task.handSetHours !== null)
    const unbookedTasks = anyHandSet ? 'no task without hand-set hours' : 'no task picked for an entry'
    container.append(cell(`Not booked to any task: ${unbookedTasks} had focus between Start and End.`, 'empty', 'incomplete'))
  }
}

export function drawUsage (usage, result, actions) {
  usage.replaceChildren()
  if (result.usageWarning !== null) {
    usage.append(cell(result.usageWarning, 'empty'))
    return
  }
  for (const entry of result.entries) {
    const childKind = entry.childKind ? childKinds[entry.childKind] : null
    const children = childKind ? childKind.rows(entry) : []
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
      usage.append(
        cell(child.name, 'name', 'child'),
        cell(child.duration, 'duration', 'child'),
        taskPicker(result.tasks, child.task, childKind.followsLabel, { date: result.date, ...childKind.choice(entry, child) }, actions)
      )
    }
  }
}

// A done task stays in the picker that still holds it, so the choice shows as made.
export function taskPicker (tasks, currentTask, noChoiceLabel, where, actions) {
  const picker = document.createElement('select')
  const addOption = (value, label) => {
    const option = document.createElement('option')
    option.value = value
    option.textContent = label
    picker.append(option)
  }
  addOption(noChoice, noChoiceLabel)
  for (const task of tasks) {
    if (!task.done || task.id === currentTask) addOption(String(task.id), task.description)
  }
  addOption(notWork, 'Not work')
  addOption(newTaskChoice, 'New task…')
  picker.value = currentTask === null ? noChoice : String(currentTask)
  picker.onchange = () => {
    if (picker.value === newTaskChoice) {
      picker.replaceWith(newTaskField(where, actions))
      return
    }
    const task = picker.value === noChoice ? null : picker.value === notWork ? notWork : Number(picker.value)
    actions.change(() => window.taskHours.assign({ ...where, task }))
  }
  return picker
}

function newTaskField (where, actions) {
  const field = document.createElement('input')
  field.type = 'text'
  field.placeholder = 'New task, then Enter'
  field.onkeydown = (event) => {
    if (event.key === 'Escape') actions.redraw()
    if (event.key !== 'Enter' || field.value.trim() === '') return
    actions.change(async () => {
      const task = await window.taskHours.createTask(field.value, where.date)
      await window.taskHours.assign({ ...where, task: task.id })
    })
  }
  field.onblur = () => { if (field.value.trim() === '') actions.redraw() }
  setTimeout(() => field.focus(), 0)
  return field
}
