import './platform.js'
import { drawStart, drawTaskTotals, drawUsage } from './utils/taskHoursWidgets.js'

const actions = { change, redraw }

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
  drawStart(document.getElementById('start'), result, actions)
  drawTaskTotals(document.getElementById('task-totals'), result, actions, { canMarkDone: true })
  drawUsage(document.getElementById('usage'), result, actions)
}

async function change (action) {
  try {
    await action()
  } catch (error) {
    showError(error)
  }
  await redraw()
}

window.onload = () => {
  document.ondragover = event => event.preventDefault()
  document.ondrop = event => event.preventDefault()
  redraw()
  // Focus time keeps growing while the window is open, so coming back to it redraws.
  window.addEventListener('focus', redraw)
}
