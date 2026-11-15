<?php
/**
 * Вывод доски промтов: вкладки задачи, карточка общего и дополнительного промта, строка частного.
 * Тот же вывод читают скрипты: отметки, даты и состояние строки они меняют атрибутами.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_PROMPT_KINDS = array(
	'common'  => array( 'Общие промты', 'общим' ),
	'private' => array( 'Частные промты', 'частным' ),
	'extra'   => array( 'Дополнительные промты', 'дополнительным' ),
);

/**
 * Вкладки задачи: «Задача» и «Доска промтов». Выводятся только у задач с доской.
 *
 * @param array<string,mixed> $task Задача (Nodes::shape()).
 * @param string              $tab  Активная вкладка: task или prompts.
 */
function office_task_tabs( array $task, string $tab ): void {
	if ( empty( $task['has_board'] ) ) {
		return;
	}
	$tabs = array(
		'task'    => array( 'Задача', $task['url'] ),
		'prompts' => array( 'Доска промтов', $task['url'] . 'prompts/' ),
	);
	echo '<nav class="tabs" aria-label="Разделы задачи">';
	foreach ( $tabs as $key => $item ) {
		printf(
			'<a class="tabs__item" href="%s"%s>%s</a>',
			esc_url( $item[1] ),
			$key === $tab ? ' aria-current="page"' : '',
			esc_html( $item[0] )
		);
	}
	echo '</nav>';
}

/**
 * Состояние частного промта: new — не начат, work — запущен, done — улучшен.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_prompt_state( array $item ): string {
	if ( $item['improved'] ) {
		return 'done';
	}
	return $item['used'] ? 'work' : 'new';
}

/**
 * Пустой пункт для шаблонов.
 *
 * @param string $kind Вид.
 * @return array<string,mixed>
 */
function office_blank_prompt( string $kind ): array {
	return array(
		'id'          => 0,
		'kind'        => $kind,
		'title'       => '',
		'text'        => '',
		'used'        => false,
		'used_at'     => null,
		'improved'    => false,
		'improved_at' => null,
		'chat_url'    => '',
		'note'        => '',
		'updated_at'  => null,
	);
}

/**
 * Меню пункта: смена вида и удаление.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_prompt_menu( array $item ): void {
	echo '<details class="menu menu--end"><summary class="icon-btn icon-btn--sm" aria-label="Действия с промтом" title="Действия с промтом">' . office_icon( 'more', 'icon--sm' ) . '</summary><div class="menu__list">'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	foreach ( OFFICE_APP_PROMPT_KINDS as $kind => $words ) {
		printf(
			'<button class="menu__item" type="button" data-prompt-kind="%s"%s>%sСделать %s</button>',
			esc_attr( $kind ),
			$kind === $item['kind'] ? ' hidden' : '',
			office_icon( 'move' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			esc_html( $words[1] )
		);
	}
	echo '<button class="menu__item menu__item--gap" type="button" data-prompt-delete>' . office_icon( 'trash' ) . 'Удалить</button></div></details>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
}

/**
 * Ручка порядка: перетаскивание и Alt + ↑ / ↓.
 */
function office_prompt_grip(): void {
	echo '<button class="icon-btn icon-btn--sm pitem__grip" type="button" data-prompt-grip aria-label="Порядок промта: Alt + ↑ / ↓" title="Перетащить. Alt + ↑ / ↓ — порядок">' . office_icon( 'grip', 'icon--sm' ) . '</button>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
}

/**
 * Атрибут id для якоря из поиска (у шаблона его нет) и версия пункта для защиты от затирания.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_prompt_anchor( array $item ): string {
	return ( $item['id'] ? sprintf( ' id="prompt-%d"', (int) $item['id'] ) : '' ) . sprintf( ' data-version="%s"', esc_attr( (string) $item['updated_at'] ) );
}

/**
 * Поле текста промта.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_prompt_text( array $item ): void {
	printf(
		'<div class="pitem__text" data-prompt-body hidden><textarea class="input pitem__area" data-prompt-field="text" rows="8" spellcheck="false" autocomplete="off" maxlength="%d" placeholder="Текст промта" aria-label="%s">%s</textarea></div>',
		(int) Office\Core\Prompts::TEXT_MAX,
		esc_attr( 'Текст промта: ' . $item['title'] ),
		esc_textarea( (string) $item['text'] )
	);
}

/**
 * Кнопки «Копировать» и «Текст».
 */
function office_prompt_buttons(): void {
	echo '<button class="btn btn--primary btn--sm" type="button" data-prompt-copy>' . office_icon( 'copy', 'icon--sm' ) . 'Копировать</button>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<button class="btn btn--soft btn--sm" type="button" data-prompt-toggle aria-expanded="false">Текст</button>';
}

/**
 * Карточка общего или дополнительного промта: название, «Копировать», текст по кнопке.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_prompt_card( array $item ): void {
	printf(
		'<article class="pitem pitem--card"%s data-prompt="%d" data-kind="%s">',
		office_prompt_anchor( $item ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- экранировано в функции.
		(int) $item['id'],
		esc_attr( (string) $item['kind'] )
	);
	echo '<div class="pitem__head">';
	printf( '<h3 class="pitem__title" data-prompt-title>%s</h3>', esc_html( (string) $item['title'] ) );
	office_prompt_menu( $item );
	office_prompt_grip();
	echo '</div><div class="pitem__acts">';
	office_prompt_buttons();
	echo '</div>';
	office_prompt_text( $item );
	echo '</article>';
}

/**
 * Отметка с датой.
 *
 * @param string              $field used или improved.
 * @param string              $label Подпись.
 * @param array<string,mixed> $item  Пункт.
 */
function office_prompt_check( string $field, string $label, array $item ): void {
	printf(
		'<label class="pitem__check pitem__check--%1$s"><input class="check" type="checkbox" data-prompt-field="%1$s"%2$s><span class="pitem__check-text"><span class="pitem__check-label">%3$s</span><span class="pitem__date" data-prompt-date="%1$s">%4$s</span></span></label>',
		esc_attr( $field ),
		$item[ $field ] ? ' checked' : '',
		esc_html( $label ),
		esc_html( office_when( $item[ $field . '_at' ] ) )
	);
}

/**
 * Строка частного промта: отметки «запущен» и «улучшен» с датами, название, ссылка на чат, заметка, действия.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_prompt_row( array $item ): void {
	$url = (string) $item['chat_url'];
	printf(
		'<article class="pitem pitem--row"%s data-prompt="%d" data-kind="private" data-state="%s">',
		office_prompt_anchor( $item ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- экранировано в функции.
		(int) $item['id'],
		esc_attr( office_prompt_state( $item ) )
	);
	echo '<div class="pitem__grid">';
	office_prompt_check( 'used', 'Запущен', $item );
	printf( '<div class="pitem__name"><h3 class="pitem__title" data-prompt-title>%s</h3></div>', esc_html( (string) $item['title'] ) );
	office_prompt_check( 'improved', 'Улучшен', $item );
	printf(
		'<div class="pitem__link"><input class="input" type="url" inputmode="url" data-prompt-field="chat_url" value="%1$s" maxlength="%2$d" placeholder="Ссылка на чат" aria-label="Ссылка на чат" autocomplete="off"><a class="icon-btn icon-btn--sm" href="%3$s" target="_blank" rel="noopener noreferrer" data-prompt-open aria-label="Открыть чат" title="Открыть чат"%4$s>%5$s</a></div>',
		esc_attr( $url ),
		(int) Office\Core\Prompts::URL_MAX,
		esc_url( '' === $url ? '#' : $url, array( 'http', 'https' ) ),
		'' === $url ? ' hidden' : '',
		office_icon( 'arrow-up-right', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<textarea class="input pitem__note" data-prompt-field="note" rows="1" maxlength="%d" placeholder="Заметка" aria-label="Заметка" autocomplete="off">%s</textarea>',
		(int) Office\Core\Prompts::NOTE_MAX,
		esc_textarea( (string) $item['note'] )
	);
	echo '<div class="pitem__acts">';
	office_prompt_buttons();
	office_prompt_menu( $item );
	office_prompt_grip();
	echo '</div></div>';
	office_prompt_text( $item );
	echo '</article>';
}
