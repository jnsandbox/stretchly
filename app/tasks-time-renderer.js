import './platform.js'
import { drawDayTotal, drawEnd, drawStart, drawTaskTotals, drawUsage, taskHoursActions } from './utils/taskHoursWidgets.js'

// A left-out stretch being added, shown until both its times are typed.
let addingLeftOut = false
// The earlier day stepped to, or null for today.
let shownDate = null

const actions = taskHoursActions({
  errorElement: document.getElementById('error'),
  shownDate: () => shownDate,
  draw: (result) => {
    document.getElementById('day').textContent = `Tasks and time, ${result.date}`
    document.getElementById('day-incomplete').classList.toggle('hidden', !result.dayTotal.incomplete)
    drawDaySteps(result)
    drawStart(document.getElementById('start'), result, actions)
    drawEnd(document.getElementById('end'), result, actions)
    drawLeftOut(result)
    drawDayTotal(document.getElementById('day-total'), result, { withParts: true })
    drawTaskTotals(document.getElementById('task-totals'), result, actions, { canMarkDone: true })
    drawUsage(document.getElementById('usage'), result, actions)
  }
})

function drawDaySteps ({ previousDate, nextDate }) {
  const step = (date) => {
    shownDate = date
    addingLeftOut = false
    actions.redraw()
  }
  const previousButton = document.getElementById('previous-day')
  previousButton.onclick = () => step(previousDate)
  const nextButton = document.getElementById('next-day')
  nextButton.disabled = nextDate === null
  nextButton.onclick = () => { if (nextDate !== null) step(nextDate) }
  document.getElementById('usage-heading').textContent = nextDate === null ? 'Today\'s usage' : 'Usage'
}

function cell (text, ...classNames) {
  const element = document.createElement('span')
  element.textContent = text
  element.classList.add(...classNames)
  return element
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

function drawLeftOut ({ date, leftOut }) {
  const list = document.getElementById('left-out')
  list.replaceChildren()
  const save = (stretches) => {
    addingLeftOut = false
    actions.change(() => window.taskHours.setLeftOut({ date, stretches }))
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
    list.append(timeField(stretch.from, changed('from')), timeField(stretch.until, changed('until')), cell(stretch.duration, 'duration'), removeButton)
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
  const buttons = document.createElement('div')
  buttons.classList.add('actions')
  const addButton = document.createElement('button')
  addButton.textContent = 'Add stretch'
  addButton.onclick = () => {
    addingLeftOut = true
    drawLeftOut({ date, leftOut })
  }
  buttons.append(addButton)
  if (leftOut.edited) {
    const proposalButton = document.createElement('button')
    proposalButton.textContent = 'Use the proposal from the log'
    proposalButton.onclick = () => save(null)
    buttons.append(proposalButton)
  } else {
    buttons.append(cell('Proposed from the log', 'note'))
  }
  list.append(buttons)
}

window.onload = () => {
  document.ondragover = event => event.preventDefault()
  document.ondrop = event => event.preventDefault()
  actions.redraw()
  // Focus time keeps growing while the window is open, so coming back to it redraws.
  window.addEventListener('focus', actions.redraw)
}
