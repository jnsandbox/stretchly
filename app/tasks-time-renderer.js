import './platform.js'
import { cell, drawDayTotal, drawEnd, drawStart, drawTaskTotals, drawUsage, taskHoursActions, taskPicker } from './utils/taskHoursWidgets.js'

// A left-out stretch being added, shown until both its times are typed.
let addingLeftOut = false
// The earlier day stepped to, or null for today.
let shownDate = null

const actions = taskHoursActions({
  errorElement: document.getElementById('error'),
  savedElement: document.getElementById('saved'),
  shownDate: () => shownDate,
  draw: (result) => {
    document.getElementById('day').textContent = `Tasks and time, ${result.date}`
    document.getElementById('day-incomplete').classList.toggle('hidden', !result.dayTotal.incomplete)
    drawDaySteps(result)
    document.getElementById('usage-heading').textContent = result.isToday ? 'Today\'s usage' : 'Usage'
    drawStart(document.getElementById('start'), result, actions)
    drawEnd(document.getElementById('end'), result, actions)
    drawLeftOut(result)
    drawBreaks(result)
    drawCalls(result)
    drawDayTotal(document.getElementById('day-total'), result)
    drawTaskTotals(document.getElementById('task-totals'), result, actions)
    drawUsage(document.getElementById('usage'), result, actions)
  }
})

function localDateKey (moment) {
  const padded = (number) => String(number).padStart(2, '0')
  return `${moment.getFullYear()}-${padded(moment.getMonth() + 1)}-${padded(moment.getDate())}`
}

function drawDaySteps ({ date, isToday, previousDate, nextDate }) {
  const step = (date) => {
    shownDate = date
    addingLeftOut = false
    actions.redraw()
  }
  const previousButton = document.getElementById('previous-day')
  previousButton.onclick = () => step(previousDate)
  const nextButton = document.getElementById('next-day')
  nextButton.disabled = isToday
  nextButton.onclick = () => step(nextDate)
  const dayPicker = document.getElementById('day-picker')
  dayPicker.value = date
  dayPicker.max = localDateKey(new Date())
  // A year typed digit by digit passes through years like 0002 and 0202, which are not loaded.
  dayPicker.onchange = () => {
    const picked = dayPicker.value
    if (picked === '' || picked > dayPicker.max || Number(picked.slice(0, 4)) < 1000) return
    step(picked)
  }
  // A date left half typed or past today goes back to the day shown.
  dayPicker.onblur = () => { dayPicker.value = date }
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

function drawLeftOut ({ date, leftOut, breaks }) {
  const list = document.getElementById('left-out')
  list.replaceChildren()
  if (breaks !== null) {
    list.append(cell(`The log saw ${breaks.loggedAwayDuration} away in spells of 30 minutes or more.`, 'empty'))
    return
  }
  const save = (stretches) => {
    addingLeftOut = false
    actions.change(() => window.taskHours.setLeftOut({ date, stretches }))
  }
  // Saved as typed, so a stretch shown cut at now keeps its later end.
  const current = leftOut.stretches.map(({ from, until, typed }) => typed ?? { from, until })
  leftOut.stretches.forEach((stretch, index) => {
    const changed = (key) => (value) => {
      if (value === null) return
      save(current.map((other, otherIndex) => otherIndex === index ? { ...other, [key]: value } : other))
    }
    const removeButton = document.createElement('button')
    removeButton.textContent = 'Remove'
    removeButton.onclick = () => save(current.filter((other, otherIndex) => otherIndex !== index))
    list.append(timeField(stretch.from, changed('from')), timeField(stretch.until, changed('until')), cell(leftOut.stretches[index].duration, 'duration'), removeButton)
  })
  if (addingLeftOut) {
    const fromField = timeField(null, () => saveWhenTyped())
    const untilField = timeField(null, () => saveWhenTyped())
    const saveWhenTyped = () => {
      if (fromField.value === '' || untilField.value === '') return
      save([...current, { from: fromField.value, until: untilField.value }])
    }
    list.append(fromField, untilField, cell('', 'duration'), cell(''))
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

// One amount for the day's breaks, in place of the stretches; emptying it brings them back.
function drawBreaks ({ date, breaks }) {
  const container = document.getElementById('breaks')
  container.replaceChildren()
  const field = document.createElement('input')
  field.type = 'text'
  field.placeholder = 'like 1h or 1.25h'
  const storedText = breaks === null ? '' : breaks.duration
  field.value = storedText
  // Redrawing removes the field, which blurs it, so the field is done after its first save or Escape.
  let finished = false
  const save = () => {
    if (finished || field.value.trim() === storedText) return
    finished = true
    actions.change(() => window.taskHours.setBreaks({ date, breaks: field.value }))
  }
  field.onkeydown = (event) => {
    if (event.key === 'Enter') save()
    if (event.key === 'Escape') {
      finished = true
      actions.redraw()
    }
  }
  field.onblur = save
  container.append(cell('Breaks', 'label'), field, cell('one amount for the day, in place of the stretches', 'hint'))
}

// Each call with its start and end, and the task its whole time is booked to, which is
// its room's choice in the usage list.
function drawCalls (result) {
  const list = document.getElementById('calls')
  list.replaceChildren()
  if (result.calls.length === 0) {
    const when = result.isToday ? ' today' : ''
    list.append(cell(`No calls${when} outside the focus-only rooms.`, 'empty'))
    return
  }
  for (const call of result.calls) {
    // A time left as proposed is stored as null, so it keeps following the log.
    const save = (times) => {
      const start = times.start === call.proposed.start ? null : times.start
      const end = times.end === call.proposed.end ? null : times.end
      actions.change(() => window.taskHours.setCallTimes({ date: result.date, call: call.name, start, end }))
    }
    const shown = { start: call.start, end: call.end }
    const where = { date: result.date, entry: call.entry, part: call.name }
    const proposal = document.createElement('button')
    proposal.textContent = 'Use the proposal'
    proposal.onclick = () => save({ start: null, end: null })
    list.append(
      cell(call.name, 'name'),
      timeField(call.start, (start) => save({ ...shown, start })),
      timeField(call.end, (end) => save({ ...shown, end })),
      cell(call.duration, 'duration'),
      taskPicker(result.tasks, call.task, 'No task', where, actions),
      call.edited ? proposal : cell(`proposed ${call.proposed.start} to ${call.proposed.end}`, 'note')
    )
  }
}

// Defaults to the whole previous month, the one booked at the start of a month.
function drawHoursExport () {
  const now = new Date()
  document.getElementById('export-from').value = localDateKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  document.getElementById('export-until').value = localDateKey(new Date(now.getFullYear(), now.getMonth(), 0))
  window.taskHours.exportIdentity().then(({ user, email }) => {
    document.getElementById('export-user').value = user
    document.getElementById('export-email').value = email
  })
  const result = document.getElementById('export-result')
  const showResult = (text, failed = false) => {
    result.textContent = text
    result.classList.toggle('note', !failed)
    result.classList.toggle('warning', failed)
  }
  document.getElementById('export-button').onclick = async () => {
    const from = document.getElementById('export-from').value
    const until = document.getElementById('export-until').value
    if (from === '' || until === '' || from > until) {
      showResult('Give a From day on or before the To day.')
      return
    }
    try {
      const exported = await window.taskHours.exportHours({
        from,
        until,
        user: document.getElementById('export-user').value.trim(),
        email: document.getElementById('export-email').value.trim()
      })
      const written = exported.filePath === null ? 'Not exported.' : `Exported ${exported.rowCount} rows to ${exported.filePath}.`
      const incomplete = exported.incompleteDays.length === 0
        ? ''
        : ` Left out, missing Start or End: ${exported.incompleteDays.join(', ')}.`
      showResult(written + incomplete)
    } catch (error) {
      showResult(`Could not export: ${error.message}`, true)
    }
  }
}

// The view takes the Long break window's colour, read again on focus so a colour picked in
// Preferences shows when the view is next brought forward.
async function applyMainColor () {
  const mainColor = await window.settings.get('mainColor')
  // Plain mainColor, without the break window's transparency: a view you type into stays opaque.
  document.body.style.setProperty('--main-background', mainColor)
  document.body.classList.toggle('ffffff', mainColor.toLowerCase() === '#ffffff')
}

window.onload = () => {
  applyMainColor()
  drawHoursExport()
  document.ondragover = event => event.preventDefault()
  document.ondrop = event => event.preventDefault()
  actions.redraw()
  window.taskHours.filePath().then((filePath) => {
    document.getElementById('saving-note').textContent = `Every change is saved as you make it, to ${filePath}.`
  })
  // Focus time keeps growing while the window is open, so coming back to it redraws.
  window.addEventListener('focus', actions.redraw)
  window.addEventListener('focus', applyMainColor)
}
