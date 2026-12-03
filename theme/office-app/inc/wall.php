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
		'favorite'   => false,
	);
}

/**
 * Карточка стены (макет `wall.*`): в шапке пилюля типа со значком, у промта кнопка «Копировать», меню «…» (при наведении) и
 * ручка порядка; ниже заголовок, тело (длинное скрипт сворачивает) и «Показать целиком». Кнопка «Копировать» у карточки типа
 * «промт» без блока промта: у блока своя кнопка. Меню строит скрипт: «Править», «Переместить в раздел» (справочник),
 * «Копировать текст», «Удалить».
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
	$favorite    = ! empty( $card['favorite'] );
	printf( '<article class="wc" id="card-%1$d" data-card="%1$d" data-type="%2$s"%4$s%5$s aria-label="%3$s">', (int) $id, esc_attr( $type ), esc_attr( $title ), $has_section ? ' data-section="' . (int) $card['section_id'] . '"' : '', $favorite ? ' data-fav' : '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<header class="wc__h">';
	printf( '<span class="wc__k" data-card-type>%s<span>%s</span></span>', office_icon( $icon, 'icon--sm' ), esc_html( $label ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<span class="wc__fav" data-card-fav role="img" aria-label="Избранная карточка" title="Избранная карточка"%s>%s</span>', $favorite ? '' : ' hidden', office_icon( 'star', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<span class="wc__sp"></span>';
	printf( '<button class="wc__fold" type="button" data-card-fold>%s<span>Свернуть</span></button>', office_icon( 'chev-up', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<button class="sbtn wc__copy" type="button" data-card-copy%s>%s<span>Копировать</span></button>',
		'prompt' === $type && '' !== (string) $card['view'] && ! str_contains( (string) $card['view'], 'class="prompt"' ) ? '' : ' hidden',
		office_icon( 'copy', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn wc__more" type="button" data-card-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Действия">%s</button>',
		esc_attr( 'Действия с карточкой «' . $title . '»' ),
		office_icon( 'more', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="wc__grip" type="button" data-card-grip aria-label="%s" title="Перетащи. Стрелки или Alt + ↑ / ↓ — порядок">%s</button>',
		esc_attr( 'Порядок карточки «' . $title . '»: Alt + ↑ / ↓' ),
		office_icon( 'grip', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</header>';
	printf( '<h3 class="wc__t" data-card-title>%s</h3>', esc_html( $title ) );
	printf(
		'<div class="wc__b prose" data-card-body%s>%s</div>',
		'' === (string) $card['view'] ? ' hidden' : '',
		$card['view'] // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	);
	echo '<button class="wc__more2" type="button" data-card-more aria-expanded="false" hidden>Показать целиком</button>';
	echo '</article>';
}

/**
 * Выпадающий список разделов («Раздел: Все ⌄») со счётчиками и пунктом «Управлять разделами».
 * Выводится только когда у стены (справочника или проекта) есть хотя бы один раздел.
 *
 * @param array<string,mixed> $wall       Стена из Wall::get().
 * @param string              $aria_label Подпись группы радиокнопок.
 */
function office_wall_section_menu( array $wall, string $aria_label ): void {
	if ( empty( $wall['sections'] ) ) {
		return;
	}
	?>
	<div class="menu wallbar__sec" data-section-menu>
		<button class="sbtn wallbar__sbtn" type="button" aria-haspopup="menu" aria-expanded="false" data-section-btn><span class="wallbar__cap">Раздел:</span> <span data-section-cur>Все</span><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		<div class="menu__list wallbar__list" role="radiogroup" aria-label="<?php echo esc_attr( $aria_label ); ?>" data-section-list hidden>
			<label class="menu__item"><input class="sr" type="radio" name="section-filter" value="all" checked data-section-filter><span>Все</span><span class="count" data-section-count="all"><?php echo (int) $wall['total']; ?></span></label>
			<?php foreach ( $wall['sections'] as $office_section ) : ?>
				<label class="menu__item"><input class="sr" type="radio" name="section-filter" value="<?php echo (int) $office_section['id']; ?>" data-section-filter><span><?php echo esc_html( $office_section['name'] ); ?></span><span class="count" data-section-count="<?php echo (int) $office_section['id']; ?>"><?php echo (int) $office_section['count']; ?></span></label>
			<?php endforeach; ?>
			<label class="menu__item"<?php echo (int) ( $wall['unsectioned'] ?? 0 ) > 0 ? '' : ' hidden'; ?> data-section-pill="none"><input class="sr" type="radio" name="section-filter" value="none" data-section-filter><span>Без раздела</span><span class="count" data-section-count="none"><?php echo (int) ( $wall['unsectioned'] ?? 0 ); ?></span></label>
			<div class="menu__sep"></div>
			<button class="menu__item" type="button" data-sections-menu><span><?php echo office_icon( 'list', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?> Управлять разделами</span></button>
		</div>
	</div>
	<span class="wallbar__div"></span>
	<?php
}

/**
 * Фильтры стены: выпадающий список разделов (если разделы есть) и пилюли типов с числом карточек.
 * Пилюля типа без карточек скрыта, скрипт показывает её, когда карточка появляется.
 *
 * @param array<string,mixed> $wall    Стена из Wall::get().
 * @param bool                $project Информация проекта, а не справочник.
 */
function office_wall_filters( array $wall, bool $project ): void {
	if ( ! $project ) {
		office_wall_filters_reference( $wall );
		return;
	}
	office_wall_section_menu( $wall, 'Раздел информации' );
	?>
		<div class="picks" role="radiogroup" aria-label="Тип карточек">
			<label class="chip chip--pick"><input class="sr" type="radio" name="type-filter" value="all" checked data-type-filter>Все <span class="count" data-type-count="all"><?php echo (int) $wall['total']; ?></span></label>
			<?php foreach ( office_card_types() as $office_key => $office_type ) : ?>
				<label class="chip chip--pick"<?php echo $wall['types'][ $office_key ] > 0 ? '' : ' hidden'; ?> data-type-pill="<?php echo esc_attr( $office_key ); ?>"><input class="sr" type="radio" name="type-filter" value="<?php echo esc_attr( $office_key ); ?>" data-type-filter><?php echo esc_html( $office_type[2] ); ?> <span class="count" data-type-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $wall['types'][ $office_key ]; ?></span></label>
			<?php endforeach; ?>
		</div>
		<div class="picks wall-cols" role="radiogroup" aria-label="Колонок в ряду не больше">
			<span class="wall-cols__t">Колонок</span>
			<?php foreach ( array( 3, 4, 5 ) as $office_n ) : ?>
				<label class="chip chip--pick"><input class="sr" type="radio" name="wall-cols" value="<?php echo (int) $office_n; ?>"<?php echo 5 === $office_n ? ' checked' : ''; ?> data-wall-cols><?php echo (int) $office_n; ?></label>
			<?php endforeach; ?>
		</div>
	<?php
}

/**
 * Плашка справочника в одну строку: «Раздел: Все ⌄» (выпадающий список с числами и пунктом «Управлять разделами»), пилюли типов и «Избранные»;
 * справа «Колонок 5 / 4 / 3 / 2» и «Свернуть все». Радиокнопки те же, что были у пилюль, скрипт стены их не отличает.
 *
 * @param array<string,mixed> $wall Стена из Wall::get().
 */
function office_wall_filters_reference( array $wall ): void {
	?>
	<div class="wallbar">
		<div class="wallbar__f">
			<?php office_wall_section_menu( $wall, 'Раздел справочника' ); ?>
			<div class="picks" role="radiogroup" aria-label="Тип карточек">
				<label class="chip chip--pick"><input class="sr" type="radio" name="type-filter" value="all" checked data-type-filter>Все <span class="count" data-type-count="all"><?php echo (int) $wall['total']; ?></span></label>
				<?php foreach ( office_card_types() as $office_key => $office_type ) : ?>
					<label class="chip chip--pick"<?php echo $wall['types'][ $office_key ] > 0 ? '' : ' hidden'; ?> data-type-pill="<?php echo esc_attr( $office_key ); ?>"><input class="sr" type="radio" name="type-filter" value="<?php echo esc_attr( $office_key ); ?>" data-type-filter><?php echo esc_html( $office_type[2] ); ?> <span class="count" data-type-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $wall['types'][ $office_key ]; ?></span></label>
				<?php endforeach; ?>
				<label class="chip chip--pick chip--fav"><input class="sr" type="checkbox" data-fav-filter><?php echo office_icon( 'star', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Избранные <span class="count" data-fav-count><?php echo (int) ( $wall['favorites'] ?? 0 ); ?></span></label>
			</div>
		</div>
		<div class="wallbar__v">
			<div class="picks wall-cols wall-cols--seg" role="radiogroup" aria-label="Колонок в ряду не больше">
				<span class="wall-cols__t">Колонок</span>
				<span class="seg-cols">
					<?php foreach ( array( 5, 4, 3, 2 ) as $office_n ) : ?>
						<label class="seg-cols__i"><input class="sr" type="radio" name="wall-cols" value="<?php echo (int) $office_n; ?>"<?php echo 5 === $office_n ? ' checked' : ''; ?> data-wall-cols><span><?php echo (int) $office_n; ?></span></label>
					<?php endforeach; ?>
				</span>
			</div>
			<button class="sbtn" type="button" data-fold-all aria-pressed="false" title="Развернуть все длинные карточки" aria-label="Развернуть все"><?php echo office_icon( 'fold', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="lbl">Развернуть все</span></button>
		</div>
	</div>
	<?php
}

/**
 * Кнопки стены карточек в строке заголовка: «Разделы» и «Новая карточка» (общие для справочника и информации проекта).
 */
function office_wall_reference_actions(): void {
	printf(
		'<button class="btn btn--line" type="button" data-sections-manage>%s<span>Разделы</span></button><button class="btn btn--ink" type="button" data-card-new>%s<span>Новая карточка</span></button>',
		office_icon( 'list', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		office_icon( 'plus', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Кнопки в заголовке информации проекта: «Разделы» и «Новая карточка».
 */
function office_wall_new_button(): void {
	office_wall_reference_actions();
}
