import React from 'react'
import { BookOpen, Download, FileText, Globe } from 'lucide-react'

const USER_GUIDE_BOOKS = [
  {
    id: 'en',
    langBadge: 'Simple English',
    title: 'ExBOS Step-by-Step User Guide Book (English)',
    subtitle: 'Plain, easy-to-follow manual with screenshots covering sign-up, Buy & Sell, offline POS, stock, branches, WhatsApp, and Trash & Undo.',
    pdfUrl: '/guides/ExBOS_User_Guide_Simple_English.pdf',
    docxUrl: '/guides/ExBOS_User_Guide_Simple_English.docx',
    odtUrl: '/guides/ExBOS_User_Guide_Simple_English.odt'
  },
  {
    id: 'rw',
    langBadge: 'Ikinyarwanda',
    title: 'Igitabo cyo Gukoresha ExBOS Intambwe ku Ntambwe (Kinyarwanda)',
    subtitle: 'Amabwiriza yoroshye hamwe n’amashusho agaragaza uko winjira, ugurisha (na offline), ucunga ububiko, amashami, WhatsApp na Trash & Undo.',
    pdfUrl: '/guides/ExBOS_User_Guide_Kinyarwanda.pdf',
    docxUrl: '/guides/ExBOS_User_Guide_Kinyarwanda.docx',
    odtUrl: '/guides/ExBOS_User_Guide_Kinyarwanda.odt'
  }
]

export default function UserGuideDownloadsCard({ compact = false }) {
  return (
    <section
      data-testid="user-guide-downloads"
      className={`rounded-3xl border border-[#9EDCFF]/25 bg-gradient-to-br from-[#071544]/90 via-[#0A2786]/75 to-[#03091F]/95 shadow-xl ${
        compact ? 'p-5 space-y-4' : 'p-6 sm:p-8 space-y-6'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#218DFF]/20 border border-[#9EDCFF]/35 text-[#9EDCFF] text-[11px] font-orbitron font-bold uppercase tracking-wider">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Official Step-by-Step User Guide Books</span>
          </span>
          <h2 className={`font-orbitron font-black text-white ${compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'}`}>
            Download &amp; Print the ExBOS User Manual
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Available in both Simple English and Kinyarwanda with annotated screenshots. Download PDF to read or print, or choose editable Word (.docx) / LibreOffice (.odt) to customize for your staff.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {USER_GUIDE_BOOKS.map((book) => (
          <div
            key={book.id}
            data-testid={`guide-book-${book.id}`}
            className="rounded-2xl bg-[#030B24]/75 border border-white/10 p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#218DFF]/20 text-[#9EDCFF] text-[11px] font-bold">
                <Globe className="w-3 h-3" />
                <span>{book.langBadge}</span>
              </div>
              <h3 className="font-orbitron text-sm sm:text-base font-bold text-white leading-snug">
                {book.title}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {book.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
              <a
                href={book.pdfUrl}
                download
                data-testid={`download-guide-${book.id}-pdf`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#218DFF] hover:bg-[#1045CA] text-white text-xs font-bold no-underline transition shadow"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PDF</span>
              </a>
              <a
                href={book.docxUrl}
                download
                data-testid={`download-guide-${book.id}-docx`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[#9EDCFF] text-xs font-semibold no-underline transition"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Word (.docx)</span>
              </a>
              <a
                href={book.odtUrl}
                download
                data-testid={`download-guide-${book.id}-odt`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 text-xs font-semibold no-underline transition"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>LibreOffice (.odt)</span>
              </a>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
