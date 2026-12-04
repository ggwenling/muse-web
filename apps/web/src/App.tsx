import { Badge } from '@/components/arc/badge/badge'

const sections = [
  { id: 'subscriptions', name: '订阅' },
  { id: 'todos', name: '待办' },
  { id: 'schedule', name: '日程' },
]

export default function App() {
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-8 px-6 py-3">
          <span className="text-lg font-semibold">Muse Web</span>
          <nav aria-label="主要导航">
            <ul className="flex flex-wrap gap-x-1">
              {sections.map(({ id, name }) => (
                <li key={id}>
                  <a
                    className="block rounded-md px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-100"
                    href={`#${id}`}
                  >
                    {name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">仪表盘</h1>
        <div className="grid gap-4 sm:grid-cols-3">
          {sections.map(({ id, name }) => (
            <section
              key={id}
              id={id}
              tabIndex={-1}
              aria-labelledby={`${id}-heading`}
              className="rounded-xl border border-slate-200 bg-white p-5 target:border-teal-700"
            >
              <h2 id={`${id}-heading`} className="mb-2 text-base font-semibold">
                {name}
              </h2>
              <Badge>{`暂无${name}`}</Badge>
            </section>
          ))}
        </div>
      </main>
    </>
  )
}
