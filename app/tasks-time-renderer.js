import './platform.js'

// The value the task-hours module stores for time that is not work.
const notWork = 'not-work'
const noChoice = ''
const newTaskChoice = 'new-task'

// Workspaces whose chats are unfolded, kept across redraws.
const unfoldedEntries = new Set()
// A left-out stretch being added, shown until both its times are typed.
let addingLeftOut = false

function cell (text, ...classNames) {
  const element = document.createElement('span')
  element.textContent = text
  element.classList.add(...classNames)
  return element
}

function showError (error) {
  const errorElement = document.getElementById('error')
  errorElement.textContent = `Could not save or load task hours: ${error.message}`
  errorElement.classList.remove('hidden')
}

async function redraw () {
  let result
  try {
    result = await window.taskHours.dayResult()
  } catch (error) {
    showError(error)
    return
  }
  document.getElementById('day').textContent = `Tasks and time, ${result.date}`
  drawDayTimes(result)
  drawLeftOut(result)
  drawDayTotal(result)
  drawTaskTotals(result)
  drawUsage(result)
}

async function change (action) {
  try {
    await action()
  } catch (error) {
    showError(error)
  }
  await redraw()
}

function durationText (seconds) {
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

function bookedText (hours) {
  return `${hours.toFixed(2)} h`
}

// Saved on Enter or on leaving the field: a time field holds a valid time after the first
// minute digit, so saving on each change would redraw under the cursor.
function timeField (value, onChange) {
  const field = document.createElement('input')
  field.type = 'time'
  field.value = value || ''
  let saved = field.value
  const commit = () => {
    if (field.value === saved) return
    saved = field.value
    onChange(field.value === '' ? null : field.value)
  }
  field.onblur = commit
  field.onkeydown = (event) => { if (event.key === 'Enter') commit() }
  return field
}

function drawDayTimes ({ date, start, end, dayTotal }) {
  const dayTimes = document.getElementById('day-times')
  dayTimes.replaceChildren(
    cell('Start', 'label'),
    timeField(start, value => change(() => window.taskHours.setStart({ date, start: value }))),
    cell('End', 'label'),
    timeField(end, value => change(() => window.taskHours.setEnd({ date, end: value })))
  )
  if (dayTotal.incomplete) {
    dayTimes.append(cell('Incomplete: type Start and End, with End after Start, to book hours.', 'incomplete'))
  }
}

function drawLeftOut ({ date, leftOut }) {
  const list = document.getElementById('left-out')
  list.replaceChildren()
  const save = (stretches) => {
    addingLeftOut = false
    change(() => window.taskHours.setLeftOut({ date, stretches }))
  }
  const current = leftOut.stretches.map(({ from, until }) => ({ from, until }))
  current.forEach((stretch, index) => {
    const changed = (key) => (value) => {
      if (value === null) return
      save(current.map((other, otherIndex) => otherIndex === index ? { ...other, [key]: value } : other))
    }
    const removeButton = document.createElement('button')
    removeButton.textContent = 'Remove'
    removeButton.onclick = () => save(current.filter((other, otherIndex) => otherIndex !== index))
    list.append(timeField(stretch.from, changed('from')), timeField(stretch.until, changed('until')), cell(durationText(stretch.seconds), 'duration'), removeButton)
  })
  if (addingLeftOut) {
    const fromField = timeField(null, () => saveWhenTyped())
    const untilField = timeField(null, () => saveWhenTyped())
    const saveWhenTyped = () => {
      if (fromField.value === '' || untilField.value === '') return
      save([...current, { from: fromField.value, until: untilField.value }])
    }
    list.append(fromField, untilField, cell('', 'duration'), cell('', 'done'))
  } else if (current.length === 0) {
    list.append(cell(leftOut.edited ? 'Nothing left out.' : 'No away spell of 30 minutes or more between Start and End.', 'empty'))
  }
  const actions = document.createElement('div')
  actions.classList.add('actions')
  const addButton = document.createElement('button')
  addButton.textContent = 'Add stretch'
  addButton.onclick = () => {
    addingLeftOut = true
    drawLeftOut({ date, leftOut })
  }
  actions.append(addButton)
  if (leftOut.edited) {
    const proposalButton = document.createElement('button')
    proposalButton.textContent = 'Use the proposal from the log'
    proposalButton.onclick = () => save(null)
    actions.append(proposalButton)
  } else {
    actions.append(cell('Proposed from the log', 'note'))
  }
  list.append(actions)
}

function drawDayTotal ({ dayTotal }) {
  const total = document.getElementById('day-total')
  total.replaceChildren()
  if (dayTotal.incomplete) {
    total.append(cell('Books nothing until Start and End are set.', 'empty'))
    return
  }
  total.append(
    cell('Start to End', 'name'), cell(durationText(dayTotal.spanSeconds), 'duration'),
    cell('Left out', 'name'), cell(`− ${durationText(dayTotal.leftOutSeconds)}`, 'duration'),
    cell('Not work', 'name'), cell(`− ${durationText(dayTotal.notWorkSeconds)}`, 'duration'),
    cell('Working time', 'name', 'sum'), cell(durationText(dayTotal.workSeconds), 'duration', 'sum'),
    cell('Booked, to the nearest quarter hour', 'name', 'sum'), cell(bookedText(dayTotal.bookedHours), 'duration', 'sum')
  )
}

function drawTaskTotals ({ tasks, notWorkDuration, notWorkSeconds }) {
  const totals = document.getElementById('task-totals')
  totals.replaceChildren()
  if (tasks.length === 0) {
    totals.append(cell('No tasks yet. Type one into a task picker below.', 'empty'))
    return
  }
  totals.append(cell('', 'heading'), cell('Focus', 'heading', 'duration'), cell('Booked', 'heading', 'duration'), cell('', 'heading'))
  for (const task of tasks) {
    totals.append(cell(task.description, 'name'), cell(task.duration, 'duration'), cell(bookedText(task.bookedHours), 'duration'))
    if (task.done) {
      totals.append(cell('done', 'done'))
    } else {
      const doneButton = document.createElement('button')
      doneButton.textContent = 'Mark done'
      doneButton.onclick = () => change(() => window.taskHours.markTaskDone(task.id))
      totals.append(doneButton)
    }
  }
  if (notWorkSeconds > 0) totals.append(cell('Not work', 'name'), cell(notWorkDuration, 'duration'), cell('', 'duration'), cell('', 'done'))
}

function drawUsage (result) {
  const usage = document.getElementById('usage')
  usage.replaceChildren()
  if (result.entries.length === 0) {
    usage.append(cell('No window data today. Is the focus-log extension running?', 'empty'))
    return
  }
  for (const entry of result.entries) {
    const children = entry.chats || entry.parts || []
    const foldable = Boolean(entry.chats)
    const unfolded = !foldable || unfoldedEntries.has(entry.name)
    const nameCell = cell(foldable ? `${unfolded ? '▾' : '▸'} ${entry.name}` : entry.name, 'name')
    if (foldable) {
      nameCell.classList.add('foldable')
      nameCell.onclick = () => {
        if (unfoldedEntries.has(entry.name)) unfoldedEntries.delete(entry.name)
        else unfoldedEntries.add(entry.name)
        drawUsage(result)
      }
    }
    // The Other line sums entries too short to pick a task for.
    const picker = 'task' in entry ? taskPicker(result.tasks, entry.task, 'No task', { date: result.date, entry: entry.name }) : cell('', 'picker')
    usage.append(nameCell, cell(entry.duration, 'duration'), picker)
    if (!unfolded) continue
    for (const child of children) {
      const choice = entry.chats
        ? { date: result.date, entry: entry.name, chat: child.name }
        : { date: result.date, entry: entry.name, part: child.name }
      usage.append(
        cell(child.name, 'name', 'child'),
        cell(child.duration, 'duration', 'child'),
        taskPicker(result.tasks, child.task, entry.chats ? 'As workspace' : 'As site', choice)
      )
    }
  }
}

// A done task stays in the picker that still holds it, so the choice shows as made.
function taskPicker (tasks, currentTask, noChoiceLabel, where) {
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
      picker.replaceWith(newTaskField(where))
      return
    }
    const task = picker.value === noChoice ? null : picker.value === notWork ? notWork : Number(picker.value)
    change(() => window.taskHours.assign({ ...where, task }))
  }
  return picker
}

function newTaskField (where) {
  const field = document.createElement('input')
  field.type = 'text'
  field.placeholder = 'New task, then Enter'
  field.onkeydown = (event) => {
    if (event.key === 'Escape') redraw()
    if (event.key !== 'Enter' || field.value.trim() === '') return
    change(async () => {
      const task = await window.taskHours.createTask(field.value)
      await window.taskHours.assign({ ...where, task: task.id })
    })
  }
  field.onblur = () => { if (field.value.trim() === '') redraw() }
  setTimeout(() => field.focus(), 0)
  return field
}

window.onload = () => {
  document.ondragover = event => event.preventDefault()
  document.ondrop = event => event.preventDefault()
  redraw()
  // Focus time keeps growing while the window is open, so coming back to it redraws.
  window.addEventListener('focus', redraw)
}
