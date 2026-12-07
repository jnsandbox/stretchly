import './platform.js'
import { drawStart, drawTaskTotals, drawUsage, taskHoursActions } from './utils/taskHoursWidgets.js'

const actions = taskHoursActions({
  errorElement: document.getElementById('error'),
  draw: (result) => {
    document.getElementById('day').textContent = `Tasks and time, ${result.date}`
    drawStart(document.getElementById('start'), result, actions)
    drawTaskTotals(document.getElementById('task-totals'), result, actions, { canMarkDone: true })
    drawUsage(document.getElementById('usage'), result, actions)
  }
})

window.onload = () => {
  document.ondragover = event => event.preventDefault()
  document.ondrop = event => event.preventDefault()
  actions.redraw()
  // Focus time keeps growing while the window is open, so coming back to it redraws.
  window.addEventListener('focus', actions.redraw)
}
