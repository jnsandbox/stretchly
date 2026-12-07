import { expect } from 'vitest'
import { choiceText } from '../app/utils/taskHoursWidgets'

describe('the choice the Long break window shows in place of a task picker', () => {
  const tasks = [
    { id: 1, description: 'Active learning analysis', done: false },
    { id: 2, description: 'Old report', done: true }
  ]

  it('is the chosen task\'s description, a done task included', () => {
    expect(choiceText(tasks, 1, 'No task')).toBe('Active learning analysis')
    expect(choiceText(tasks, 2, 'As workspace')).toBe('Old report')
  })

  it('is the picker\'s no-choice label when nothing is chosen', () => {
    expect(choiceText(tasks, null, 'No task')).toBe('No task')
    expect(choiceText(tasks, null, 'As site')).toBe('As site')
  })

  it('is Not work for time marked as not work', () => {
    expect(choiceText(tasks, 'not-work', 'No task')).toBe('Not work')
  })
})
