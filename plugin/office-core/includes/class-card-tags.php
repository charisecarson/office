<?php
/**
 * Теги карточек сводной и справочника: четыре встроенных (можно переименовать и сменить значок) и свои.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Список тегов хранится одной опцией. В заметке лежит короткий код: встроенный (`data`) или свой (`t1`, `t2`, …).
 */
final class Card_Tags {

	private const OPTION   = 'office_card_tags';
	public const MAX       = 30;
	public const LABEL_MAX = 30;

	/** Встроенные теги: подпись, значок, множественное число. */
	public const BUILTIN = array(
		'article' => array( 'Статья', 'file-text', 'Статьи' ),
		'prompt'  => array( 'Промт', 'prompt', 'Промты' ),
		'data'    => array( 'Данные', 'database', 'Данные' ),
		'link'    => array( 'Ссылка', 'link', 'Ссылки' ),
		'contact' => array( 'Контакт', 'user', 'Контакты' ),
	);

	/** Значки, из которых выбирается значок тега. */
	public const ICONS = array( 'database', 'link', 'user', 'prompt', 'tag', 'file', 'file-text', 'image', 'note', 'pin', 'flag', 'home', 'projects', 'reference', 'settings' );

	/**
	 * Сохранённое состояние.
	 *
	 * @return array{builtin:array<string,array{0:string,1:string}>,custom:list<array{slug:string,label:string,icon:string}>,next:int}
	 */
	private static function stored(): array {
		$raw = get_option( self::OPTION, array() );
		$raw = is_array( $raw ) ? $raw : array();
		return array(
			'builtin' => is_array( $raw['builtin'] ?? null ) ? $raw['builtin'] : array(),
			'custom'  => is_array( $raw['custom'] ?? null ) ? array_values( $raw['custom'] ) : array(),
			'next'    => max( 1, (int) ( $raw['next'] ?? 1 ) ),
		);
	}

	/**
	 * Все теги в порядке показа.
	 *
	 * @return list<array{slug:string,label:string,icon:string,plural:string,builtin:bool}>
	 */
	public static function all(): array {
		$state = self::stored();
		$out   = array();
		foreach ( self::BUILTIN as $slug => $def ) {
			$over  = $state['builtin'][ $slug ] ?? null;
			$label = is_array( $over ) && isset( $over[0] ) ? (string) $over[0] : $def[0];
			$icon  = is_array( $over ) && isset( $over[1] ) && in_array( $over[1], self::ICONS, true ) ? (string) $over[1] : $def[1];
			$out[] = array(
				'slug'    => $slug,
				'label'   => $label,
				'icon'    => $icon,
				'plural'  => $label === $def[0] ? $def[2] : $label,
				'builtin' => true,
			);
		}
		foreach ( $state['custom'] as $tag ) {
			$out[] = array(
				'slug'    => (string) $tag['slug'],
				'label'   => (string) $tag['label'],
				'icon'    => in_array( $tag['icon'] ?? '', self::ICONS, true ) ? (string) $tag['icon'] : 'tag',
				'plural'  => (string) $tag['label'],
				'builtin' => false,
			);
		}
		return $out;
	}

	/**
	 * Допустимые коды.
	 *
	 * @return list<string>
	 */
	public static function slugs(): array {
		return array_column( self::all(), 'slug' );
	}

	/**
	 * Слово тега в Markdown: подпись строчными.
	 *
	 * @param string $slug Код.
	 */
	public static function word( string $slug ): string {
		foreach ( self::all() as $tag ) {
			if ( $tag['slug'] === $slug ) {
				return mb_strtolower( $tag['label'] );
			}
		}
		return mb_strtolower( self::BUILTIN['data'][0] );
	}

	/**
	 * Заменяет список тегов. Встроенные можно только переименовать и сменить значок;
	 * своих тегов, которых нет в списке, больше нет: их карточки становятся «Данными».
	 *
	 * @param mixed $items Список {slug?, label, icon}.
	 * @return list<array<string,mixed>>|\WP_Error Новый список тегов.
	 */
	public static function replace( mixed $items ) {
		if ( ! is_array( $items ) ) {
			return Db::bad( 'office_bad_tags', 'Список тегов не разобран.' );
		}
		$state   = self::stored();
		$known   = array_column( $state['custom'], 'slug' );
		$builtin = array();
		$custom  = array();
		$seen    = array();
		$next    = $state['next'];

		foreach ( $items as $item ) {
			if ( ! is_array( $item ) ) {
				return Db::bad( 'office_bad_tags', 'Тег не разобран.' );
			}
			$label = Text::line( $item['label'] ?? '' );
			$icon  = (string) ( $item['icon'] ?? '' );
			$slug  = (string) ( $item['slug'] ?? '' );
			if ( '' === $label || Text::length( $label ) > self::LABEL_MAX || preg_match( '/[\[\]\\\\]/u', $label ) ) {
				return Db::bad( 'office_bad_tag_label', 'Название тега: от 1 до ' . self::LABEL_MAX . ' знаков, без квадратных скобок и обратной косой.' );
			}
			if ( ! in_array( $icon, self::ICONS, true ) ) {
				return Db::bad( 'office_bad_tag_icon', 'Такого значка для тега нет.' );
			}
			$key = mb_strtolower( str_replace( 'ё', 'е', $label ) );
			if ( isset( $seen[ $key ] ) ) {
				return Db::bad( 'office_dup_tag', 'Тег «' . $label . '» уже есть.' );
			}
			$seen[ $key ] = true;

			if ( isset( self::BUILTIN[ $slug ] ) ) {
				$builtin[ $slug ] = array( $label, $icon );
			} elseif ( in_array( $slug, $known, true ) ) {
				$custom[ $slug ] = array(
					'slug'  => $slug,
					'label' => $label,
					'icon'  => $icon,
				);
			} else {
				$slug            = 't' . $next;
				$custom[ $slug ] = array(
					'slug'  => $slug,
					'label' => $label,
					'icon'  => $icon,
				);
				++$next;
			}
		}
		if ( count( $custom ) > self::MAX ) {
			return Db::bad( 'office_too_many_tags', 'Своих тегов не больше ' . self::MAX . '.' );
		}

		$removed = array_diff( $known, array_keys( $custom ) );
		if ( $removed ) {
			global $wpdb;
			$notes = Schema::table( 'notes' );
			foreach ( $removed as $slug ) {
				$wpdb->update( $notes, array( 'card_type' => 'data' ), array( 'card_type' => $slug ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			}
		}
		update_option(
			self::OPTION,
			array(
				'builtin' => $builtin + $state['builtin'],
				'custom'  => array_values( $custom ),
				'next'    => $next,
			),
			false
		);
		return self::all();
	}
}
