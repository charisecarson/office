<?php
/**
 * Вывод стены карточек (сводная проекта и справочник). Тот же вывод читают скрипты: шаблон для новой карточки строится этой же функцией.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Теги карточек по коду: подпись, значок, множественное число для фильтра.
 *
 * @return array<string,array{0:string,1:string,2:string}>
 */
function office_card_types(): array {
	static $types = null;
	if ( null === $types ) {
		$types = array();
		foreach ( Office\Core\Card_Tags::all() as $tag ) {
			$types[ $tag['slug'] ] = array( $tag['label'], $tag['icon'], $tag['plural'] );
		}
	}
	return $types;
}

/**
 * Пустая карточка для шаблона скрипта.
 *
 * @return array<string,mixed>
 */
function office_blank_card(): array {
	return array(
		'id'         => 0,
		'title'      => '',
		'card_type'  => 'data',
		'view'       => '',
		'section_id' => 0,
	);
}

/**
 * Карточка стены: тип, заголовок, тело (длинное скрипт сворачивает), действия. Кнопка «Копировать» у карточки типа «промт»
 * без блока промта: у блока своя кнопка.
 *
 * @param array<string,mixed> $card Карточка из Notes::shape().
 */
function office_wall_card( array $card ): void {
	$id    = (int) $card['id'];
	$type  = isset( office_card_types()[ (string) $card['card_type'] ] ) ? (string) $card['card_type'] : 'data';
	$title = (string) $card['title'];
	$label = office_card_types()[ $type ][0];
	$icon  = office_card_types()[ $type ][1];

	$has_section = array_key_exists( 'section_id', $card );
	printf( '<article class="wcard" id="card-%1$d" data-card="%1$d" data-type="%2$s"%4$s aria-label="%3$s">', (int) $id, esc_attr( $type ), esc_attr( $title ), $has_section ? ' data-section="' . (int) $card['section_id'] . '"' : '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<header class="wcard__head">';
	printf( '<span class="wcard__type" data-card-type>%s<span>%s</span></span>', office_icon( $icon, 'icon--sm' ), esc_html( $label ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<div class="wcard__actions">';
	printf(
		'<button class="btn btn--soft btn--sm wcard__copy" type="button" data-card-copy%s>%s<span>Копировать</span></button>',
		'prompt' === $type && '' !== (string) $card['view'] && ! str_contains( (string) $card['view'], 'class="prompt"' ) ? '' : ' hidden',
		office_icon( 'copy', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	if ( $has_section ) {
		printf(
			'<button class="icon-btn icon-btn--sm" type="button" data-card-section aria-label="Переместить в раздел" data-tip="В раздел">%s</button>',
			office_icon( 'move', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	printf(
		'<button class="icon-btn icon-btn--sm" type="button" data-card-edit aria-label="Править" data-tip="Править">%s</button>',
		office_icon( 'pencil', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn icon-btn--sm" type="button" data-card-delete aria-label="Удалить" data-tip="Удалить">%s</button>',
		office_icon( 'trash', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn icon-btn--sm wcard__grip" type="button" data-card-grip aria-label="%s" title="Перетащить. Alt + ↑ / ↓ — порядок">%s</button>',
		esc_attr( 'Порядок карточки «' . $title . '»: Alt + ↑ / ↓' ),
		office_icon( 'grip', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</div></header>';
	printf( '<h3 class="wcard__title" data-card-title>%s</h3>', esc_html( $title ) );
	printf(
		'<div class="wcard__body prose" data-card-body%s>%s</div>',
		'' === (string) $card['view'] ? ' hidden' : '',
		$card['view'] // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	);
	echo '<button class="wcard__more" type="button" data-card-more aria-expanded="false" hidden>Показать целиком</button>';
	echo '</article>';
}

/**
 * Строка фильтров стены: пилюли типов с числом карточек и кнопка «Новая карточка».
 * Пилюля типа без карточек скрыта, скрипт показывает её, когда карточка появляется.
 *
 * @param array<string,mixed> $wall   Стена из Wall::get().
 * @param bool                $toggle Добавить кнопку правой колонки (сводная проекта).
 */
function office_wall_filters( array $wall, bool $toggle ): void {
	$reference = isset( $wall['sections'] );
	if ( $reference && $wall['sections'] ) :
		?>
	<div class="filters filters--sections">
		<div class="picks" role="radiogroup" aria-label="Раздел справочника">
			<label class="chip chip--pick"><input class="sr" type="radio" name="section-filter" value="all" checked data-section-filter>Все <span class="count" data-section-count="all"><?php echo (int) $wall['total']; ?></span></label>
			<?php foreach ( $wall['sections'] as $office_section ) : ?>
				<label class="chip chip--pick"><input class="sr" type="radio" name="section-filter" value="<?php echo (int) $office_section['id']; ?>" data-section-filter><?php echo esc_html( $office_section['name'] ); ?> <span class="count" data-section-count="<?php echo (int) $office_section['id']; ?>"><?php echo (int) $office_section['count']; ?></span></label>
			<?php endforeach; ?>
			<label class="chip chip--pick"<?php echo $wall['unsectioned'] > 0 ? '' : ' hidden'; ?> data-section-pill="none"><input class="sr" type="radio" name="section-filter" value="none" data-section-filter>Без раздела <span class="count" data-section-count="none"><?php echo (int) $wall['unsectioned']; ?></span></label>
		</div>
	</div>
	<?php endif; ?>
	<div class="filters">
		<div class="picks" role="radiogroup" aria-label="Тип карточек">
			<label class="chip chip--pick"><input class="sr" type="radio" name="type-filter" value="all" checked data-type-filter>Все <span class="count" data-type-count="all"><?php echo (int) $wall['total']; ?></span></label>
			<?php foreach ( office_card_types() as $office_key => $office_type ) : ?>
				<label class="chip chip--pick"<?php echo $wall['types'][ $office_key ] > 0 ? '' : ' hidden'; ?> data-type-pill="<?php echo esc_attr( $office_key ); ?>"><input class="sr" type="radio" name="type-filter" value="<?php echo esc_attr( $office_key ); ?>" data-type-filter><?php echo esc_html( $office_type[2] ); ?> <span class="count" data-type-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $wall['types'][ $office_key ]; ?></span></label>
			<?php endforeach; ?>
		</div>
		<div class="filters__end">
			<?php if ( $toggle ) : ?>
				<button class="btn btn--soft btn--toggle" type="button" aria-pressed="true" aria-expanded="true" aria-controls="side" data-side-toggle><?php echo office_icon( 'panel-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Посты и чек-листы</button>
			<?php endif; ?>
			<?php if ( $reference ) : ?>
				<button class="btn btn--soft" type="button" data-sections-manage><?php echo office_icon( 'list', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Разделы</button>
			<?php endif; ?>
			<button class="btn btn--primary" type="button" data-card-new><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новая карточка</button>
		</div>
	</div>
	<?php
}
