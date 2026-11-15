<?php
/**
 * REST: доска промтов задачи.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\Prompts as Store;
use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * GET /nodes/{id}/prompts, POST /prompts, PATCH/DELETE /prompts/{id}, POST /prompts/reorder. Всё только для office_manage.
 */
final class Prompts extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/prompts',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'index' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/prompts',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id' => self::id_arg(),
					'kind'    => self::kind_arg() + array( 'default' => 'private' ),
					'title'   => self::line_arg( Store::TITLE_MAX ),
					'text'    => self::text_arg() + array( 'default' => '' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/prompts/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id' => self::id_arg(),
					'ids'     => array(
						'type'     => 'array',
						'required' => true,
						'maxItems' => Store::MAX_ITEMS,
						'items'    => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/prompts/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'updated_at' => array(
							'type'   => 'string',
							'format' => 'date-time',
						),
						'kind'       => self::kind_arg(),
						'title'      => self::line_arg( Store::TITLE_MAX, false ),
						'text'       => self::text_arg(),
						'used'       => array( 'type' => 'boolean' ),
						'improved'   => array( 'type' => 'boolean' ),
						'chat_url'   => self::text_arg(),
						'note'       => self::text_arg(),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);
	}

	/**
	 * Пункты доски задачи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$node = Store::target( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		return rest_ensure_response(
			array(
				'has_board' => $node['has_board'],
				'items'     => Store::for_node( $node['id'] ),
			)
		);
	}

	/**
	 * Новый пункт.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$title = (string) $request['title'];
		$check = self::check_line( $title, Store::TITLE_MAX, 'Название' );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$text = self::checked_text( $request['text'], Store::TEXT_MAX, 'Текст промта' );
		if ( is_wp_error( $text ) ) {
			return $text;
		}
		$item = Store::create(
			(int) $request['node_id'],
			array(
				'kind'  => (string) $request['kind'],
				'title' => $title,
				'text'  => $text,
			)
		);
		if ( is_wp_error( $item ) ) {
			return $item;
		}
		$response = rest_ensure_response( $item );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка пункта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$fields = array();
		foreach ( array( 'kind', 'used', 'improved' ) as $key ) {
			if ( null !== $request->get_param( $key ) ) {
				$fields[ $key ] = $request->get_param( $key );
			}
		}
		if ( null !== $request->get_param( 'title' ) ) {
			$fields['title'] = (string) $request['title'];
			$check           = self::check_line( $fields['title'], Store::TITLE_MAX, 'Название' );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}
		if ( null !== $request->get_param( 'text' ) ) {
			$fields['text'] = self::checked_text( $request['text'], Store::TEXT_MAX, 'Текст промта' );
			if ( is_wp_error( $fields['text'] ) ) {
				return $fields['text'];
			}
		}
		if ( null !== $request->get_param( 'note' ) ) {
			$fields['note'] = self::checked_text( $request['note'], Store::NOTE_MAX, 'Заметка' );
			if ( is_wp_error( $fields['note'] ) ) {
				return $fields['note'];
			}
		}
		if ( null !== $request->get_param( 'chat_url' ) ) {
			$url = Store::clean_url( $request['chat_url'] );
			if ( null === $url ) {
				return Db::bad( 'office_bad_url', 'Ссылка на чат: нужен адрес, который начинается с https:// или http://.' );
			}
			$fields['chat_url'] = $url;
		}
		$expected = $request->has_param( 'updated_at' ) ? Db::from_iso( $request['updated_at'] ) : null;
		$result   = Store::update( (int) $request['id'], $fields, $expected );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Удаление пункта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$result = Store::delete( (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Порядок пунктов доски.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$result = Store::reorder( (int) $request['node_id'], array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Текст после нормализации с проверкой длины.
	 *
	 * @param mixed  $value Значение от клиента.
	 * @param int    $max   Длина в символах.
	 * @param string $label Что проверяем, для сообщения.
	 * @return string|\WP_Error
	 */
	private static function checked_text( mixed $value, int $max, string $label ) {
		$text = Store::clean_text( $value );
		if ( Text::length( $text ) > $max ) {
			return new \WP_Error( 'office_too_long', sprintf( '%s: не длиннее %d символов.', $label, $max ), array( 'status' => 400 ) );
		}
		return $text;
	}

	/**
	 * Схема аргумента «вид пункта».
	 *
	 * @return array<string,mixed>
	 */
	private static function kind_arg(): array {
		return array(
			'type' => 'string',
			'enum' => Store::KINDS,
		);
	}

	/**
	 * Схема аргумента «многострочный текст»: длину проверяет обработчик после нормализации.
	 *
	 * @return array<string,mixed>
	 */
	private static function text_arg(): array {
		return array( 'type' => 'string' );
	}
}
