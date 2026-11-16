<?php
/**
 * REST: настройки.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Settings as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET/PATCH /settings.
 */
final class Settings extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/settings',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'show' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'comment_mail' => array( 'type' => 'boolean' ),
						'max_file_mb'  => array(
							'type'              => 'integer',
							'minimum'           => 1,
							'maximum'           => 10240,
							'validate_callback' => 'rest_validate_request_arg',
							'sanitize_callback' => 'rest_sanitize_request_arg',
						),
						'calendar'     => array( 'type' => 'object' ),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/card-tags',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => static fn() => rest_ensure_response( \Office\Core\Card_Tags::all() ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => 'PUT',
					'callback'            => array( $this, 'save_tags' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'tags' => array(
							'type'     => 'array',
							'required' => true,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/settings/files-check',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'files_check' ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);
	}

	/**
	 * Сохраняет теги карточек.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function save_tags( \WP_REST_Request $request ) {
		$tags = \Office\Core\Card_Tags::replace( $request['tags'] );
		return is_wp_error( $tags ) ? $tags : rest_ensure_response( $tags );
	}

	/**
	 * Закрыт ли каталог файлов от прямых запросов.
	 */
	public function files_check(): \WP_REST_Response {
		return rest_ensure_response( \Office\Core\Files::check_protection() );
	}

	/**
	 * Текущие настройки.
	 */
	public function show(): \WP_REST_Response {
		return rest_ensure_response( Store::to_array() );
	}

	/**
	 * Сохранение настроек: письма, календарь (лимиты по дням недели и резерв), лимит файла. Лимит файла больше лимита
	 * хостинга — отказ с подсказкой.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		if ( null === $request->get_param( 'max_file_mb' ) && null === $request->get_param( 'comment_mail' ) && null === $request->get_param( 'calendar' ) ) {
			return new \WP_Error( 'office_nothing', 'Нечего сохранять.', array( 'status' => 400 ) );
		}
		if ( null !== $request->get_param( 'calendar' ) ) {
			$saved = Store::set_calendar( $request->get_param( 'calendar' ) );
			if ( is_wp_error( $saved ) ) {
				return $saved;
			}
		}
		if ( null !== $request->get_param( 'comment_mail' ) ) {
			Store::set_comment_mail( (bool) $request['comment_mail'] );
		}
		if ( null === $request->get_param( 'max_file_mb' ) ) {
			return rest_ensure_response( Store::to_array() );
		}
		$mb   = (int) $request['max_file_mb'];
		$host = Store::host_limit_mb();
		if ( $mb > $host ) {
			return new \WP_Error(
				'office_over_host_limit',
				sprintf( 'Хостинг принимает файлы до %d МБ.', $host ),
				array( 'status' => 400 )
			);
		}
		Store::set_max_file_mb( $mb );
		return rest_ensure_response( Store::to_array() );
	}
}
