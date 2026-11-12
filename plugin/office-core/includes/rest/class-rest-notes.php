<?php
/**
 * REST: заметки.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\Notes as Store;
use Office\Core\Sanitizer;
use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * GET /nodes/{id}/notes, GET/PATCH/DELETE /notes/{id}, POST /notes, GET /notes/{id}/revisions.
 */
final class Notes extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$body = array(
			'type'      => 'string',
			'maxLength' => Sanitizer::MAX,
		);
		$head = array(
			'type'              => array( 'string', 'null' ),
			'maxLength'         => Store::TITLE_MAX * 2,
			'sanitize_callback' => static fn( $value ) => Text::line( $value ),
			'validate_callback' => 'rest_validate_request_arg',
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/notes',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'index' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/notes',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id'      => self::id_arg(),
					'title'        => $head,
					'content_html' => $body + array( 'required' => true ),
					'content_md'   => $body + array( 'default' => '' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/notes/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'show' ),
					'permission_callback' => array( $this, 'can_read' ),
				),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'updated_at'   => array(
							'type'   => 'string',
							'format' => 'date-time',
						),
						'title'        => $head,
						'content_html' => $body,
						'content_md'   => $body,
						'is_pinned'    => array( 'type' => 'boolean' ),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/notes/(?P<id>\d+)/revisions',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'revisions' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Заметки узла.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		return rest_ensure_response( Store::for_node( $node['id'] ) );
	}

	/**
	 * Одна заметка.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function show( \WP_REST_Request $request ) {
		$note = self::readable_note( (int) $request['id'] );
		return is_wp_error( $note ) ? $note : rest_ensure_response( Store::shape( $note ) );
	}

	/**
	 * Версии заметки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function revisions( \WP_REST_Request $request ) {
		$note = self::readable_note( (int) $request['id'] );
		return is_wp_error( $note ) ? $note : rest_ensure_response( Store::revisions( $note['id'] ) );
	}

	/**
	 * Новая заметка.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$title = self::title( $request );
		if ( is_wp_error( $title ) ) {
			return $title;
		}
		$note = Store::create( (int) $request['node_id'], $title, (string) $request['content_html'], (string) $request['content_md'], get_current_user_id() );
		if ( is_wp_error( $note ) ) {
			return $note;
		}
		$response = rest_ensure_response( $note );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка текста, заголовка или закрепа.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$fields = array();
		if ( $request->has_param( 'title' ) ) {
			$title = self::title( $request );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			$fields['title'] = $title;
		}
		foreach ( array( 'content_html', 'content_md' ) as $key ) {
			if ( null !== $request->get_param( $key ) ) {
				$fields[ $key ] = (string) $request->get_param( $key );
			}
		}
		if ( null !== $request->get_param( 'is_pinned' ) ) {
			$fields['is_pinned'] = (bool) $request->get_param( 'is_pinned' );
		}
		if ( ! $fields ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		$expected = $request->has_param( 'updated_at' ) ? Db::from_iso( $request['updated_at'] ) : null;
		return self::respond( Store::update( (int) $request['id'], $fields, $expected ) );
	}

	/**
	 * Удаление заметки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		return self::respond( Store::delete( (int) $request['id'] ) );
	}

	/**
	 * Заголовок: пустой — null; длина проверяется после нормализации.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return string|null|\WP_Error
	 */
	private static function title( \WP_REST_Request $request ) {
		$title = $request->get_param( 'title' );
		if ( null === $title || '' === $title ) {
			return null;
		}
		$title = Text::line( $title );
		return Text::length( $title ) > Store::TITLE_MAX
			? Db::bad( 'office_too_long', sprintf( 'Заголовок: не длиннее %d символов.', Store::TITLE_MAX ) )
			: ( '' === $title ? null : $title );
	}

	/**
	 * Ответ или ошибка.
	 *
	 * @param mixed $result Результат хранилища.
	 * @return \WP_REST_Response|\WP_Error
	 */
	private static function respond( $result ) {
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
