<?php
/**
 * Блок «Заметки» (прежний «Общий список»): один текст владелицы в правой колонке главной, «Всех проектов», проекта, задачи, страниц-инструментов и календаря.
 * Страница отдаёт карточку с готовым текстом, названием и состоянием «свёрнут» и данные для скрипта (general-list.js), редактор подключается, когда карточку видно.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Заметки текущего пользователя: один запрос на страницу. Клиенту блок не показывается — null.
 *
 * @return array{html:string,md:string,text:string,updated_at:?string,title:string,collapsed:bool}|null
 */
function office_general_list_data(): ?array {
	static $data = false;
	if ( false === $data ) {
		$data = office_can_manage() ? Office\Core\General_List::get( get_current_user_id() ) : null;
	}
	return $data;
}

/**
 * Данные заметок для скрипта: первый запрос к REST не нужен. Выводится один раз на страницу.
 */
function office_general_list_json(): void {
	static $done = false;
	$data = office_general_list_data();
	if ( $done || null === $data ) {
		return;
	}
	$done = true;
	printf(
		'<script type="application/json" id="office-general-list">%s</script>' . "\n",
		wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON с JSON_HEX_TAG.
	);
}

/**
 * Подпись счётчика «1 из 4» по пунктам с галочками; пустая строка, если пунктов нет.
 *
 * @param string $html Очищенный HTML списка.
 */
function office_general_list_count( string $html ): string {
	$total = (int) preg_match_all( '~<li data-type="taskItem" data-checked="(?:true|false)"~', $html );
	if ( ! $total ) {
		return '';
	}
	$done = (int) preg_match_all( '~<li data-type="taskItem" data-checked="true"~', $html );
	return $done . ' из ' . $total;
}

/**
 * Место блока: карточка с готовым текстом. Редактор подхватывает её и переносит между местами (колонка, телефон).
 *
 * @param string $slot Место: rcol (правая колонка), phone (низ главной на телефоне), cal (правая панель календаря; её переносит calendar.js).
 */
function office_general_list_slot( string $slot ): void {
	$data = office_general_list_data();
	if ( null === $data ) {
		return;
	}
	office_general_list_json();
	$count = office_general_list_count( $data['html'] );
	$id    = esc_attr( $slot );
	$shut  = $data['collapsed'];
	?>
	<div class="gl-slot gl-slot--<?php echo $id; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- esc_attr выше. ?>" data-gl-slot="<?php echo $id; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>">
		<section class="gl<?php echo $shut ? ' is-collapsed' : ''; ?>" data-gl aria-labelledby="gl-t-<?php echo $id; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>">
			<div class="gl__h">
				<h2 class="gl__t" id="gl-t-<?php echo $id; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>"><input class="gl__ti" type="text" value="<?php echo esc_attr( $data['title'] ); ?>" maxlength="<?php echo (int) Office\Core\General_List::TITLE_MAX_LEN; ?>" autocomplete="off" spellcheck="false" aria-label="Название блока" title="Нажми, чтобы переименовать" data-gl-title></h2>
				<span class="gl__c" data-gl-count><?php echo esc_html( $count ); ?></span>
				<button class="icon-btn gl__tg" type="button" aria-expanded="<?php echo $shut ? 'false' : 'true'; ?>" aria-controls="gl-m-<?php echo $id; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>" aria-label="<?php echo $shut ? 'Развернуть' : 'Свернуть'; ?>" title="<?php echo $shut ? 'Развернуть' : 'Свернуть'; ?>" data-gl-toggle><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<div class="gl__m" id="gl-m-<?php echo $id; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>" data-gl-main<?php echo $shut ? ' hidden' : ''; ?>>
				<div class="gl__b prose" data-gl-body><?php echo Office\Core\Sanitizer::render( $data['html'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer. ?></div>
				<div class="gl__f" data-gl-foot></div>
			</div>
		</section>
	</div>
	<?php
}
