<?php
/**
 * REST: обмен Markdown.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Exporter;
use Office\Core\Importer;

defined( 'ABSPATH' ) || exit;

/**
 * GET /export/{id}?mode=content|full, POST /import.
 */
final class Exchange extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/export/(?P<id>\d+)',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'export' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'   => self::id_arg(),
					'mode' => array(
						'type'    => 'string',
						'enum'    => Exporter::MODES,
						'default' => 'content',
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/import',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'import' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'destination_id' => self::id_arg(),
					'content'        => array(
						'type'     => 'object',
						'required' => true,
					),
					'apply'          => array(
						'type'    => 'boolean',
						'default' => true,
					),
					'overwrite'      => array(
						'type'    => 'boolean',
						'default' => false,
					),
				),
			)
		);
	}

	/**
	 * Markdown узла и всего, что в нём лежит.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function export( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$result = Exporter::build( $node, (string) $request['mode'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Сверка (apply=false) или создание/обновление содержимого по готовой структуре (apply=true).
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function import( \WP_REST_Request $request ) {
		$apply     = (bool) $request['apply'];
		$overwrite = (bool) $request['overwrite'];
		$result    = Importer::run( (int) $request['destination_id'], $request['content'], get_current_user_id(), $apply, $overwrite );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( $result );
		$response->set_status( $apply ? 201 : 200 );
		return $response;
	}
}
