import './platform.js'

// The value the task-hours module stores for time that is not work.
const notWork = 'not-work'
const noChoice = ''
const newTaskChoice = 'new-task'

// Workspaces whose chats are unfolded, kept across redraws.
const unfoldedEntries = new Set()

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

function drawTaskTotals ({ tasks, notWorkDuration, notWorkSeconds }) {
  const totals = document.getElementById('task-totals')
  totals.replaceChildren()
  if (tasks.length === 0) {
    totals.append(cell('No tasks yet. Type one into a task picker below.', 'empty'))
    return
  }
  for (const task of tasks) {
    totals.append(cell(task.description, 'name'), cell(task.duration, 'duration'))
    if (task.done) {
      totals.append(cell('done', 'done'))
    } else {
      const doneButton = document.createElement('button')
      doneButton.textContent = 'Mark done'
      doneButton.onclick = () => change(() => window.taskHours.markTaskDone(task.id))
      totals.append(doneButton)
    }
  }
  if (notWorkSeconds > 0) totals.append(cell('Not work', 'name'), cell(notWorkDuration, 'duration'), cell('', 'done'))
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
