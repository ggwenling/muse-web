import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from './App'

test('renders the dashboard heading', () => {
  render(<App />)

  expect(screen.getByRole('heading', { level: 1, name: '仪表盘' })).toBeTruthy()
})
