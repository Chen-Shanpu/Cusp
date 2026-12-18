import React, { useState, useEffect } from 'react'
import { Dialog } from './ui'
import { api } from './project'
export default function ArchivePanel({ d }) {
  const [list, show] = useState(null),
    [error, set] = useState(''),
    [confirm, check] = useState('')
  function run(fn) {
    set('')
    fn().catch((e) => set(e.message))
  }
  const load = async () => show(await api('archived'))
  useEffect(() => run(load), [])
  return (
    <Dialog title="已归档项目" close={d.close}>
      <p>归档后保留文件、对话和版本。永久删除前请确认已有备份。</p>
      {error && <p className="red">{error}</p>}
      {list?.length === 0 && <p>还没有归档项目。</p>}
      {list?.map((p) => (
        <div className="member row" key={p.id}>
          <span title={p.name}>{p.name}</span>
          {confirm === p.id ? (
            <>
              <button onClick={() => check('')}>取消</button>
              <button
                className="danger"
                onClick={() =>
                  run(async () => {
                    await api('purge', { id: p.id, rev: p.rev })
                    await load()
                  })
                }
              >
                确认永久删除
              </button>
            </>
          ) : (
            <>
              <button
                className="green"
                onClick={() =>
                  run(async () => {
                    await api('restore', { id: p.id })
                    await d.switchTo(p.id)
                  })
                }
              >
                恢复
              </button>
              <button className="red" onClick={() => check(p.id)}>
                删除
              </button>
            </>
          )}
        </div>
      ))}
    </Dialog>
  )
}
