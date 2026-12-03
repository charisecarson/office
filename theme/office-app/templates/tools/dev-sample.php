<?php
/**
 * Тестовая страница-пустышка (только при OFFICE_DEV_TOOLS): таблица строк, строки приходят импортом Markdown,
 * отметка и заметка правятся на месте. Строки рисует src/js/tools/dev-sample.js из значений страницы.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Данные экрана: project, tool, title, values.
 */

defined( 'ABSPATH' ) || exit;
?>
<div class="tool-table">
	<table class="tool-grid" data-sample-table>
		<thead>
			<tr><th scope="col" class="tool-grid__ck">Готово</th><th scope="col">Строка</th><th scope="col">Заметка</th><th scope="col">Изменено</th></tr>
		</thead>
		<tbody data-sample-rows></tbody>
	</table>
</div>
<p class="empty" data-sample-empty hidden>Строк пока нет. Добавь их импортом: «Импорт из Markdown», строки вида «- row.a1.title: Название».</p>
