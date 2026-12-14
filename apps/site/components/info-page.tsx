import type { Locale } from '@/lib/locales';
import type { PageView } from '@/lib/data';
import { ContactCta, PageHero, Prose } from './page-shell';

/** Trang thông tin: tiêu đề, mở đầu, các mục; `children` là phần danh sách (ưu đãi, bài viết, việc làm) nếu có. */
export function InfoPage({ locale, page, children }: { locale: Locale; page: PageView; children?: React.ReactNode }) {
  return (
    <>
      <PageHero locale={locale} title={page.title} intro={page.intro} />
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        {page.sections.map((s) => (
          <section key={s.heading} className="mb-10">
            <h2 className="mb-3 font-serif text-2xl font-semibold text-tealBrand">{s.heading}</h2>
            <Prose text={s.body} />
          </section>
        ))}
      </div>
      {children}
      <ContactCta locale={locale} />
    </>
  );
}
